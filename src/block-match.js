/**
 * Pure helper for resolving a block recommendation to a live editor block.
 *
 * @package
 */

/**
 * Whether an editor block's computed position equals a recommendation's
 * `block_path`. A recommendation without a path (the REST analysis has
 * identified blocks by `block_ref`, not by position, since the content-ref
 * change) never matches by position: the caller falls back to the
 * content snippet instead of crashing on `undefined.length`.
 *
 * @param {number[]|undefined} entryPath Position computed from the editor's block tree.
 * @param {number[]|undefined} path      `block_path` from the recommendation, if it has one.
 * @return {boolean} True only when both are arrays with identical entries.
 */
export function pathMatches( entryPath, path ) {
	return (
		Array.isArray( entryPath ) &&
		Array.isArray( path ) &&
		entryPath.length === path.length &&
		entryPath.every( ( value, i ) => value === path[ i ] )
	);
}
