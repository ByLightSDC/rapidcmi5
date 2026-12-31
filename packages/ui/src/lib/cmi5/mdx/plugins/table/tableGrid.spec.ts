import type { Table, TableCell } from 'mdast';
import { changeColumn, tableGrid } from './tableGrid';

function label(value: string, rowSpan = 1, colSpan = 1): TableCell {
  return {
    type: 'tableCell',
    children: [{ type: 'text', value }],
    data: { rowSpan, colSpan },
  };
}

const labels = (table: Table) =>
  table.children
    .flatMap((row) =>
      row.children.flatMap((cell) =>
        cell.children.map((text) => (text.type === 'text' ? text.value : '')),
      ),
    )
    .sort();

function checkWidth(table: Table, width: number) {
  const grid = tableGrid(table.children);
  const widths = table.children.map(() => 0);
  for (const { row, width: size, height } of grid.positions.flat()) {
    for (let y = row; y < row + height; y++) widths[y] += size;
  }
  expect(grid.overlap).toBe(false);
  expect(widths).toEqual(table.children.map(() => width));
}

describe.each([0, 1, 2])('a shared cell in column %i', (column) => {
  const top = [label('A'), label('B')];
  top.splice(column, 0, label('Shared', 2));
  const original: Table = {
    type: 'table',
    children: [
      { type: 'tableRow', children: top },
      { type: 'tableRow', children: [label('C'), label('D')] },
    ],
  };
  it.each([
    ['left', column],
    ['right', column + 1],
  ] as const)('inserts to the %s without losing a cell', (_, at) => {
    const table = structuredClone(original);
    changeColumn(table, at, true);
    expect(labels(table)).toEqual(labels(original));
    checkWidth(table, 4);
  });
  it('deletes just the shared cell', () => {
    const table = structuredClone(original);
    changeColumn(table, column, false);
    expect(labels(table)).toEqual(['A', 'B', 'C', 'D']);
    checkWidth(table, 2);
  });
});

it('keeps every label exactly once at every insertion point in generated grids', () => {
  let seed = 917;
  const random = (limit: number) => {
    seed = (1664525 * seed + 1013904223) >>> 0;
    return seed % limit;
  };
  for (let trial = 0; trial < 80; trial++) {
    const width = 2 + random(7);
    const height = 2 + random(6);
    const until = Array<number>(width).fill(0);
    const original: Table = { type: 'table', children: [] };
    for (let y = 0; y < height; y++) {
      const cells: TableCell[] = [];
      for (let x = 0; x < width; x++) {
        if (until[x] > y) continue;
        let free = 1;
        while (x + free < width && until[x + free] <= y) free++;
        const columns = 1 + random(free);
        const rows = 1 + random(height - y);
        cells.push(label(`${y},${x}`, rows, columns));
        until.fill(y + rows, x, x + columns);
      }
      original.children.push({ type: 'tableRow', children: cells });
    }
    for (let x = 0; x <= width; x++) {
      const table = structuredClone(original);
      changeColumn(table, x, true);
      expect(labels(table)).toEqual(labels(original));
      checkWidth(table, width + 1);
    }
  }
});
