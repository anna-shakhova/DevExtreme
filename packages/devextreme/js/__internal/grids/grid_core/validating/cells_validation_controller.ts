import $ from '@js/core/renderer';
import type { Callback } from '@js/core/utils/callbacks';
import { equalByValue, getKeyHash } from '@js/core/utils/common';
import ValidationEngine from '@js/ui/validation_engine';
import Validator from '@js/ui/validator';
import type { Column } from '@ts/grids/grid_core/columns_controller/types';
import type { RawItemData } from '@ts/grids/grid_core/data_source_adapter/types';
import modules from '@ts/grids/grid_core/modules/modules';
import type { RowKey } from '@ts/grids/grid_core/types';

import type { BrokenRule } from './types';

interface CellToValidate {
  column: Column;
  data: RawItemData;
  value: unknown;
}

export class CellsValidationController extends modules.Controller {
  // row key hash -> column index -> the value that was found invalid
  private invalidValues!: Map<unknown, Map<number | undefined, unknown>>;

  public validated!: Callback;

  public init(): void {
    this.invalidValues ??= new Map();
  }

  protected callbackNames(): string[] {
    return ['validated'];
  }

  public publicMethods(): string[] {
    return ['validate', 'validateV1', 'validateV4WithValidator'];
  }

  public isCellInvalid(key: RowKey, column: Column, value: unknown): boolean {
    const rowValues = this.invalidValues.get(getKeyHash(key));

    // After the value is changed, the cell's own validator shows its state
    return !!rowValues?.has(column.index) && equalByValue(rowValues.get(column.index), value);
  }

  // Spike V4: runs the rules through ValidationEngine without creating validators
  public validate(): Promise<unknown> {
    return this.validateCells(async ({ column, data, value }) => {
      // The engine reads `data` and `column` for rule callbacks from here
      const validator = {
        _validationGroup: {},
        option: (name: string): unknown => (name === 'dataGetter' ? (): object => ({ data, column }) : undefined),
      };
      // The engine stores its state in the rules, so each cell needs its own copies
      const rules = column.validationRules?.map((rule) => ({ ...rule, validator }));
      // @ts-expect-error spike
      const result = ValidationEngine.validate(value, rules, column.caption);
      const { brokenRules } = await (result.complete ?? result);

      return brokenRules as BrokenRule[] | null;
    });
  }

  // Spike V1: creates a temporary validator for each cell on a detached element
  public validateV1(): Promise<unknown> {
    // Keeps the validators out of the page's default group and of the row's group
    const validationGroup = {};

    return this.validateCells(async ({ column, data, value }) => {
      // @ts-expect-error spike
      const validator = new Validator($('<div>'), {
        name: column.caption,
        validationRules: column.validationRules?.map((rule) => ({ ...rule })),
        validationGroup,
        adapter: { getValue: (): unknown => value, applyValidationResults: (): void => {} },
        dataGetter: (): object => ({ data, column }),
      });
      const result = validator.validate();
      const { brokenRules } = await (result.complete ?? result);
      validator.dispose();

      return brokenRules as BrokenRule[] | null;
    });
  }

  // Spike V4 + validator: like V4, but a callback that uses `e.validator` gets a real validator
  public async validateV4WithValidator(): Promise<unknown> {
    const validationGroup = {};
    let createdValidators = 0;

    const result = await this.validateCells(async ({ column, data, value }) => {
      let realValidator: Validator | null = null;
      const dataGetter = (): object => ({ data, column });
      const getRealValidator = (): Validator => {
        if (!realValidator) {
          createdValidators += 1;
          // @ts-expect-error spike
          realValidator = new Validator($('<div>'), {
            name: column.caption,
            validationRules: column.validationRules?.map((rule) => ({ ...rule })),
            validationGroup,
            adapter: { getValue: (): unknown => value, applyValidationResults: (): void => {} },
            dataGetter,
          });
        }
        return realValidator;
      };
      // The engine itself uses only these two members, so they do not need a real validator
      const engineMembers = {
        _validationGroup: validationGroup,
        option: (...args: unknown[]): unknown => (args.length === 1 && args[0] === 'dataGetter'
          ? dataGetter
          // @ts-expect-error spike
          : getRealValidator().option(...args)),
      };
      const validator = new Proxy(engineMembers, {
        get: (target, name): unknown => {
          if (name in target) {
            return target[name];
          }
          const member = getRealValidator()[name];
          return typeof member === 'function' ? member.bind(getRealValidator()) : member;
        },
      });

      try {
        const rules = column.validationRules?.map((rule) => ({ ...rule, validator }));
        // @ts-expect-error spike
        const cellResult = ValidationEngine.validate(value, rules, column.caption);
        const { brokenRules } = await (cellResult.complete ?? cellResult);

        return brokenRules as BrokenRule[] | null;
      } finally {
        // @ts-expect-error spike
        realValidator?.dispose();
      }
    });

    return { ...result as object, createdValidators };
  }

  private async validateCells(
    getBrokenRules: (cell: CellToValidate) => Promise<BrokenRule[] | null>,
  ): Promise<unknown> {
    const columns = this.getController('columns').getColumns()
      .filter((column) => column.validationRules?.length);
    const rows = this.getController('data').items(true)
      .filter((row) => row.rowType === 'data' && !row.removed);

    const errors = (await Promise.all(
      rows.flatMap(({ key, data }) => columns.map(async (column) => {
        const value: unknown = column.calculateCellValue(data);
        const brokenRules = await getBrokenRules({ column, data, value });

        return (brokenRules ?? []).map((rule) => ({
          key, column, message: rule.message, rule, value,
        }));
      })),
    )).flat();

    rows.forEach(({ key }) => this.invalidValues.set(getKeyHash(key), new Map()));
    errors.forEach(({ key, column, value }) => {
      this.invalidValues.get(getKeyHash(key))?.set(column.index, value);
    });
    this.validated.fire();

    return { isValid: !errors.length, errors };
  }
}
