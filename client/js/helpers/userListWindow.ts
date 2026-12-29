// Which rows of a user list group to draw: those in view plus some margin,
// so scrolling a little doesn't need new rows. Rows all have the same height.

export type RowRange = readonly [start: number, end: number];

// Rows drawn above and below the view
export const OVERSCAN_ROWS = 30;

export function rowsInView(
	count: number,
	// Where the group's first row is and where the view is, in the same coordinates
	rowsTop: number,
	viewTop: number,
	viewBottom: number,
	rowHeight: number
): RowRange {
	if (count === 0 || rowHeight <= 0 || viewBottom <= viewTop) {
		return [0, 0];
	}

	const start = Math.floor((viewTop - rowsTop) / rowHeight);
	const end = Math.ceil((viewBottom - rowsTop) / rowHeight);

	return [clamp(start, count), clamp(end, count)];
}

/** Where each row starts, and where the last one ends, for rows that differ in height. */
export function rowOffsets<T>(rows: readonly T[], heightOf: (row: T) => number): number[] {
	const offsets = [0];

	for (const row of rows) {
		offsets.push(offsets[offsets.length - 1] + heightOf(row));
	}

	return offsets;
}

/** The rows of `offsets` between two positions, relative to the first row. */
export function rowsBetween(offsets: readonly number[], top: number, bottom: number): RowRange {
	const count = offsets.length - 1;

	if (count === 0 || bottom <= top || bottom <= 0 || top >= offsets[count]) {
		return [0, 0];
	}

	// The first row that ends after `position`
	const rowAt = (position: number) => {
		let low = 0;
		let high = count;

		while (low < high) {
			const middle = (low + high) >> 1;

			if (offsets[middle + 1] > position) {
				high = middle;
			} else {
				low = middle + 1;
			}
		}

		return low;
	};

	return [rowAt(top), clamp(rowAt(bottom) + 1, count)];
}

/**
 * The rows to draw for a group: `current` while it still has every row in
 * view, otherwise the rows in view with OVERSCAN_ROWS on either side.
 */
export function rowsToDraw(
	count: number,
	inView: RowRange,
	current: RowRange | undefined,
	overscan = OVERSCAN_ROWS
): RowRange {
	const [start, end] = inView;

	if (start >= end) {
		// Nothing of the group is in view: keep drawing what was drawn, as
		// long as it's still valid, so scrolling past a group doesn't
		// redraw it.
		if (current && current[1] <= count) {
			return current;
		}

		return [0, 0];
	}

	if (current && current[0] <= start && current[1] >= end && current[1] <= count) {
		return current;
	}

	return [clamp(start - overscan, count), clamp(end + overscan, count)];
}

function clamp(n: number, count: number) {
	return Math.max(0, Math.min(n, count));
}
