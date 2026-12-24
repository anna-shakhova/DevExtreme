  import '../js/__internal/integration/jquery';
import '../js/ui/data_grid';
import $ from 'jquery';
import { setupThemeSelector } from './themeSelector.ts';

const getData = (): any[] => [
  { id: 1, name: 'John', email: 'john@test.com', min: 1, max: 5 },
  { id: 2, name: '', email: 'anna@test.com', min: 2, max: 6 }, // name: required
  { id: 3, name: 'Tom', email: 'taken@test.com', min: 3, max: 7 }, // email: async
  { id: 4, name: 'Eva', email: 'eva@test.com', min: 9, max: 4 }, // max: custom, uses data
  { id: 5, name: '', email: 'taken@test.com', min: 9, max: 5 }, // all three
  // page 2
  { id: 6, name: 'Kate', email: 'kate@test.com', min: 1, max: 3 },
  { id: 7, name: '', email: 'bob@test.com', min: 2, max: 8 }, // name: required
  { id: 8, name: 'Max', email: 'max@test.com', min: 5, max: 6 },
  { id: 9, name: 'Lily', email: 'taken@test.com', min: 7, max: 2 }, // email: async, max: custom
  { id: 10, name: 'Paul', email: 'paul@test.com', min: 3, max: 9 },
  // every 10th record has an empty name
  ...Array.from({ length: 190 }, (_, i) => ({
    id: i + 11, name: (i + 11) % 10 ? `Name ${i + 11}` : '', email: `user${i + 11}@test.com`, min: 1, max: 5,
  })),
].map((item) => ({ ...item, phone: item.id % 4 ? '555' : '' }));

const element = (id: string): any => document.getElementById(id);

// Uses the same error row as save does
function showErrorRows(grid: any, errors: any[]): void {
  const errorHandling = grid.getController('errorHandling');
  const mode = element('error-rows').value;
  const messages = new Map<unknown, string[]>();

  errorHandling.removeErrorRow();
  errors
    .filter(({ column }) => mode === 'all' || (mode === 'hidden' && !column.visible))
    .forEach(({ key, message }) => messages.set(key, [...messages.get(key) ?? [], message]));
  messages.forEach((rowMessages, key) => {
    const rowIndex = grid.getRowIndexByKey(key);
    if (rowIndex >= 0) {
      errorHandling.renderErrorRow(rowMessages.join(', '), rowIndex);
    }
  });
}

async function validate(grid: any, method = 'validate'): Promise<void> {
  const start = performance.now();
  try {
    const { isValid, errors, createdValidators } = await grid[method]();
    const time = Math.round(performance.now() - start);
    const created = createdValidators === undefined ? '' : `, validators created: ${createdValidators}`;
    const lines = errors.map(({ key, column, message }) => `${key} | ${column.dataField} | ${message}`);

    showErrorRows(grid, errors);
    element('result').textContent = [`isValid: ${isValid} (${method}, ${time} ms${created})`, ...lines].join('\n');
  } catch (e) {
    element('result').textContent = `${method} failed: ${e}`;
  }
}

function createGrid(): void {
  let isLoaded = false;

  element('result').textContent = '';

  $('#widget-container').empty().append('<div>').children()
    .dxDataGrid({
      dataSource: getData(),
      keyExpr: 'id',
      showBorders: true,
      height: 400,
      scrolling: { mode: element('scrolling').value },
      paging: { pageSize: element('scrolling').value === 'standard' ? 5 : 20 },
      editing: {
        mode: element('mode').value,
        allowUpdating: true,
        allowAdding: true,
        allowDeleting: true,
      },
      columns: [
        'id',
        { dataField: 'name', validationRules: [{ type: 'required' }] },
        {
          dataField: 'email',
          validationRules: [{
            type: 'async',
            message: 'Email is taken',
            validationCallback: ({ value }) => new Promise((resolve) => {
              setTimeout(() => resolve(value !== 'taken@test.com'), 500);
            }),
          }],
        },
        'min',
        {
          dataField: 'max',
          validationRules: [{
            type: 'custom',
            message: 'Max must be greater than Min',
            validationCallback: ({ value, data, validator }) => {
              if (element('use-validator').checked) {
                validator.element().attr('data-checked', 'true'); // any member of a real validator
              }
              return value > data.min;
            },
          }],
        },
        // Only for the error rows: the value is empty in every 4th record
        ...element('error-rows').value ? [{
          dataField: 'phone',
          visible: false,
          validationRules: [{ type: 'required', message: 'Phone is required (hidden column)' }],
        }] : [],
      ],
      // One such column is enough for the grid to create its own validators in all cells with rules
      customizeColumns(columns) {
        const mode = element('show-editor-always').value;

        columns.forEach((column) => {
          column.showEditorAlways = mode === 'all' || mode === column.dataField;
        });
      },
      onContentReady({ component }) {
        if (!isLoaded && element('on-load').checked) {
          isLoaded = true;
          validate(component);
        }
      },
    });
}

window.addEventListener('load', () => {
  setupThemeSelector('theme-selector')
    .catch((err) => console.error('Theme loading failed:', err))
    .then(() => {
      createGrid();
      element('mode').addEventListener('change', createGrid);
      element('scrolling').addEventListener('change', createGrid);
      element('error-rows').addEventListener('change', createGrid);
      element('show-editor-always').addEventListener('change', createGrid);
      element('on-load').addEventListener('change', createGrid);
      const getGrid = (): any => ($('#widget-container').children() as any).dxDataGrid('instance');
      element('validate').addEventListener('click', () => validate(getGrid()));
      element('validate-v1').addEventListener('click', () => validate(getGrid(), 'validateV1'));
      element('validate-v4-validator').addEventListener('click', () => validate(getGrid(), 'validateV4WithValidator'));
    });
});
