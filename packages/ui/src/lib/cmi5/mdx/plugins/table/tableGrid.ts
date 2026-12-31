import type { Table, TableCell, TableRow } from 'mdast';

// Simple tables always use the current first row for headings. Derive it
// without changing the stored cells so a row inserted above takes its place.
export function hasImplicitHeading(rows: TableRow[]) {
  return (
    hasSimpleHeading(rows) &&
    !rows[0]?.children.some((cell) => cell.data?.tag === 'th')
  );
}

export function hasSimpleHeading(rows: TableRow[]) {
  const explicit = rows[0]?.children[0]?.data?.tag === 'th';
  return (
    rows.length > 0 &&
    rows[0].data?.section !== 'tfoot' &&
    !rows.some((row, index) =>
      row.children.some(
        ({ data }) =>
          (data?.tag === 'th') !== (index === 0 && explicit) ||
          (data?.rowSpan ?? 1) !== 1 ||
          (data?.colSpan ?? 1) !== 1,
      ),
    )
  );
}

interface Position {
  cell: TableCell;
  row: number;
  column: number;
  width: number;
  height: number;
}

/** Keep one entry per real cell, even for a span running to the end of a group. */
export function tableGrid(rows: TableRow[]) {
  let width = 0;
  let otherWidth = 0;
  let widest = 0;
  let overlap = false;
  let through = 0;
  let above: Position[] = [];
  const positions = rows.map(({ children, data }, row) => {
    if (row === through) {
      through = row + 1;
      while (
        through < rows.length &&
        !rows[through].data?.startsSection &&
        rows[through].data?.section === data?.section
      )
        through++;
      above = [];
    }
    let column = 0;
    let index = 0;
    const placed = children.map((cell) => {
      while (index < above.length && above[index].column <= column) {
        const taken = above[index++];
        column = Math.max(column, taken.column + taken.width);
      }
      const position = {
        cell,
        row,
        column,
        width: cell.data?.colSpan ?? 1,
        height: Math.min(
          through - row,
          cell.data?.rowSpan === 0 ? through - row : (cell.data?.rowSpan ?? 1),
        ),
      };
      column += position.width;
      if (index < above.length && above[index].column < column) overlap = true;
      return position;
    });
    const end = above.reduce(
      (right, item) => Math.max(right, item.column + item.width),
      column,
    );
    if (end > width) {
      otherWidth = width;
      width = end;
      widest = row;
    } else otherWidth = Math.max(otherWidth, end);
    above = above
      .concat(placed)
      .filter((item) => item.row + item.height > row + 1)
      .sort((a, b) => a.column - b.column);
    return placed;
  });
  // A single overlong span should not add empty columns to every new row.
  // Only the working grid is bounded until the author edits the structure.
  if (!overlap && otherWidth && width > otherWidth) {
    const cells = positions[widest];
    const index = cells.findIndex(
      (item) => item.width > 1 && item.column + item.width > otherWidth,
    );
    if (index !== -1) {
      const excess = Math.min(cells[index].width - 1, width - otherWidth);
      cells[index].width -= excess;
      width -= excess;
      for (const item of cells.slice(index + 1)) item.column -= excess;
    }
  }
  return { positions, width, overlap };
}

function resize(cell: TableCell, axis: 'rowSpan' | 'colSpan', size: number) {
  const data = { ...cell.data };
  if (size === 1) delete data[axis];
  else data[axis] = size;
  return { ...cell, data };
}

// A span ending at the edge of its group must not cover a newly added row.
function positionsForEdit(table: Table) {
  const { positions } = tableGrid(table.children);
  for (const cells of positions) {
    cells.forEach((item, index) => {
      if ((item.cell.data?.rowSpan ?? 1) !== item.height)
        item.cell = resize(item.cell, 'rowSpan', item.height);
      if ((item.cell.data?.colSpan ?? 1) !== item.width)
        item.cell = resize(item.cell, 'colSpan', item.width);
      table.children[item.row].children[index] = item.cell;
    });
  }
  return positions;
}

/** A column can pass through a heading and skip cells occupied by earlier rows. */
export function changeColumn(table: Table, column: number, insert: boolean) {
  const positions = positionsForEdit(table);
  let coveredUntil = 0;
  table.children.forEach((row, y) => {
    if (y < coveredUntil) return;
    const cells = positions[y];
    const index = cells.findIndex((item) => item.column + item.width > column);
    const item = cells[index];
    if (insert && (!item || item.column >= column)) {
      row.children.splice(item ? index : cells.length, 0, {
        type: 'tableCell',
        children: [],
      });
    } else if (item) {
      coveredUntil = y + item.height;
      if (item.width === 1) row.children.splice(index, 1);
      else
        row.children[index] = resize(
          item.cell,
          'colSpan',
          item.width + (insert ? 1 : -1),
        );
    }
  });
}

/** Shared labels remain beside their surviving rows even if their first row goes. */
export function changeRowSpans(table: Table, row: number, inserted?: TableRow) {
  const positions = positionsForEdit(table);
  const covered = new Set<number>();
  const following = positions[row + 1] ?? [];
  positions.forEach((cells, y) => {
    if (y > row || (inserted && y === row)) return;
    cells.forEach(({ cell, column, width, height }, index) => {
      if (height <= 1 || y + height <= row) return;
      const updated = resize(cell, 'rowSpan', height + (inserted ? 1 : -1));
      if (y === row)
        following.push({
          cell: updated,
          row: row + 1,
          column,
          width,
          height: height - 1,
        });
      else table.children[y].children[index] = updated;
      if (inserted)
        for (let x = column; x < column + width; x++) covered.add(x);
    });
  });
  if (inserted)
    inserted.children = inserted.children.filter((_, x) => !covered.has(x));
  else if (table.children[row + 1]) {
    table.children[row + 1].children = following
      .sort((a, b) => a.column - b.column)
      .map((item) => item.cell);
  }
}
