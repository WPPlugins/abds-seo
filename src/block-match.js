/**
 * Pure helpers for resolving a block recommendation to a live editor block.
 *
 * The REST analysis names the block by `block_ref` (see ./content-ref.js).
 * Resolution order: the ref, then the content snippet when the text was
 * edited after the analysis ran, then nothing — never a guess.
 *
 * @package
 */

import { blockRef } from './content-ref';

/**
 * Finds the editor block a recommendation is about by its `block_ref`.
 *
 * Two blocks of one type with identical text (two empty images, two
 * repeated paragraphs) share a ref. The analysis lists them in document
 * order, so the Nth recommendation with a given ref/type/issue belongs to
 * the Nth block with that ref and type.
 *
 * @param {Array<{clientId: string, name: string, block: Object}>} flatBlocks Flattened editor blocks, document order.
 * @param {Object}                                                 rec        One `block_recommendations` entry.
 * @param {number}                                                 occurrence How many earlier recommendations had the same ref, type and issue.
 * @return {?string} clientId of the matching block, or null.
 */
export function findByRef( flatBlocks, rec, occurrence = 0 ) {
	if ( ! rec || ! rec.block_ref ) {
		return null;
	}

	const candidates = flatBlocks.filter(
		( entry ) =>
			entry.name === rec.block_type &&
			blockRef( entry.block ) === rec.block_ref
	);

	return candidates[ occurrence ]?.clientId ?? null;
}

/**
 * How many recommendations before `index` repeat the same ref, type and
 * issue as the one at `index`.
 *
 * @param {Array}  recommendations The analysis' `block_recommendations`.
 * @param {number} index           Position of the recommendation in question.
 * @return {number} Zero-based occurrence.
 */
export function occurrenceOf( recommendations, index ) {
	const rec = recommendations[ index ];
	let count = 0;

	for ( let i = 0; i < index; i++ ) {
		const other = recommendations[ i ];
		if (
			other.block_ref === rec.block_ref &&
			other.block_type === rec.block_type &&
			other.issue === rec.issue
		) {
			count++;
		}
	}

	return count;
}
