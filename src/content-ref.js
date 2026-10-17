/**
 * JS counterpart of ABDS_SEO_Content_Ref::of() and of the text normalization
 * in ABDS_SEO_Block_Content_Adapter (includes/content-analysis/). The REST
 * analysis identifies the block a recommendation is about by `block_ref`, a
 * hash of that block's normalized text; the editor has to compute the same
 * value for its own blocks to find the right one.
 *
 * The contract, in one place:
 *  1. A unit's text is its own markup (inner blocks excluded) with <script>
 *     and <style> elements dropped, every other tag replaced by a space,
 *     whitespace runs collapsed to one space and the ends trimmed. Entities
 *     are NOT decoded.
 *  2. ref = 'u' + FNV-1a 32-bit over the UTF-8 bytes of that text, 8 lower
 *     hex digits.
 *
 * "Whitespace" is what PCRE means by \s under the /u modifier (Unicode
 * space separators plus the ASCII and NEL line breaks), which is NOT what
 * JavaScript's \s means (JS also counts U+FEFF and omits U+0085). The class
 * below spells the PCRE set out. tests/fixtures/content-ref.json, read by
 * both the PHP and the JS test suites, pins the two sides together.
 *
 * @package
 */

const FNV_OFFSET_BASIS = 0x811c9dc5;
const FNV_PRIME = 0x01000193;

// PCRE2 \s with PCRE2_UTF|PCRE2_UCP: Z (Zs, Zl, Zp) plus \t \n \v \f \r and U+0085.
const WHITESPACE = ( () => {
	const hex = ( code ) =>
		String.fromCharCode( 92 ) +
		'u' +
		code.toString( 16 ).padStart( 4, '0' );
	const ranges = [
		[ 0x09, 0x0d ],
		[ 0x20, 0x20 ],
		[ 0x85, 0x85 ],
		[ 0xa0, 0xa0 ],
		[ 0x1680, 0x1680 ],
		[ 0x2000, 0x200a ],
		[ 0x2028, 0x2029 ],
		[ 0x202f, 0x202f ],
		[ 0x205f, 0x205f ],
		[ 0x3000, 0x3000 ],
	];
	return new RegExp(
		'[' +
			ranges
				.map( ( [ from, to ] ) =>
					to > from ? hex( from ) + '-' + hex( to ) : hex( from )
				)
				.join( '' ) +
			']+',
		'g'
	);
} )();

/**
 * Normalizes unit markup to plain text, exactly as the PHP adapter does.
 *
 * @param {string} html Markup of one unit.
 * @return {string} Plain, whitespace-collapsed text.
 */
export function stripHtml( html ) {
	return String( html )
		.replace( /<(script|style)[^>]*?>[\s\S]*?<\/\1>/gi, ' ' )
		.replace( /<[^>]*>/g, ' ' )
		.replace( WHITESPACE, ' ' )
		.replace( /^ +| +$/g, '' );
}

/**
 * FNV-1a 32-bit hash of normalized text, formatted like the PHP side.
 *
 * @param {string} text Normalized unit text.
 * @return {string} 'u' followed by 8 lowercase hex digits.
 */
export function contentRef( text ) {
	const bytes = new TextEncoder().encode( text );
	let hash = FNV_OFFSET_BASIS;

	for ( let i = 0; i < bytes.length; i++ ) {
		// eslint-disable-next-line no-bitwise
		hash ^= bytes[ i ];
		// eslint-disable-next-line no-bitwise
		hash = Math.imul( hash, FNV_PRIME ) >>> 0;
	}

	return 'u' + hash.toString( 16 ).padStart( 8, '0' );
}

/**
 * The markup the server sees for an editor block, reduced to what carries
 * text. The server hashes the block's own innerHTML, which excludes inner
 * blocks, so containers (a list whose items are inner blocks, a group)
 * contribute no text here either.
 *
 * @param {Object} block Editor block ({ name, attributes }).
 * @return {string} Markup whose stripped text equals the server's unit text.
 */
export function blockOwnMarkup( block ) {
	const attributes = block?.attributes || {};
	const parts = [];

	// RichTextData in current Gutenberg, a string in older versions: String()
	// yields the HTML in both cases.
	if ( attributes.content !== undefined && attributes.content !== null ) {
		parts.push( String( attributes.content ) );
	}

	if ( 'core/image' === block?.name && attributes.caption ) {
		parts.push( String( attributes.caption ) );
	}

	// Pre-6.x list format keeps its items in one attribute instead of
	// inner blocks.
	if ( 'core/list' === block?.name && attributes.values ) {
		parts.push( String( attributes.values ) );
	}

	return parts.join( ' ' );
}

/**
 * The ref the server would compute for an editor block.
 *
 * @param {Object} block Editor block ({ name, attributes }).
 * @return {string} 'u' + 8 hex digits.
 */
export function blockRef( block ) {
	return contentRef( stripHtml( blockOwnMarkup( block ) ) );
}
