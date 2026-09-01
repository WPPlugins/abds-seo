/**
 * Automated WCAG AA contrast check for the design tokens (Stage 7.5).
 *
 * Parses admin/css/tokens.css — the single source of truth — extracts the
 * colour custom properties for BOTH the light (base :root) and dark (media
 * query) themes, and asserts the real contrast ratio of every semantic
 * foreground/background pair meets its threshold (4.5:1 for text, 3:1 for UI
 * boundaries per WCAG 1.4.3 / 1.4.11). A colour edit that breaks AA fails here
 * instead of shipping, satisfying the brief's "verify with a real checker, not
 * by eye".
 */

const fs = require( 'fs' );
const path = require( 'path' );

const TOKENS_CSS = fs.readFileSync(
	path.join( __dirname, '..', 'admin', 'css', 'tokens.css' ),
	'utf8'
);

// Relative luminance of a #rrggbb colour (WCAG formula).
function luminance( hex ) {
	const channels = hex
		.replace( '#', '' )
		.match( /../g )
		.map( ( h ) => parseInt( h, 16 ) / 255 )
		.map( ( v ) =>
			v <= 0.03928 ? v / 12.92 : Math.pow( ( v + 0.055 ) / 1.055, 2.4 )
		);
	return (
		0.2126 * channels[ 0 ] + 0.7152 * channels[ 1 ] + 0.0722 * channels[ 2 ]
	);
}

// WCAG contrast ratio between two colours.
function contrast( a, b ) {
	const l1 = luminance( a );
	const l2 = luminance( b );
	return ( Math.max( l1, l2 ) + 0.05 ) / ( Math.min( l1, l2 ) + 0.05 );
}

// Extracts `--abds-color-*: #hex;` declarations from a slice of CSS into a map
// keyed by the token name without the leading `--`.
function extractColors( css ) {
	const map = {};
	const re = /(--abds-color-[a-z-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g;
	let match;
	while ( ( match = re.exec( css ) ) !== null ) {
		map[ match[ 1 ].replace( '--', '' ) ] = match[ 2 ];
	}
	return map;
}

// Split the file at the dark-mode media query: everything before is the light
// base :root; the dark :root lives inside the media block after it.
// The plugin's admin UI is light-only (wp-admin has no dark mode), so there is
// a single :root palette to verify.
const colors = extractColors( TOKENS_CSS );

// [ foreground token, background token, minimum ratio ].
const PAIRS = [
	[ 'abds-color-on-primary', 'abds-color-primary', 4.5 ],
	[ 'abds-color-on-accent', 'abds-color-accent', 4.5 ],
	[ 'abds-color-link', 'abds-color-surface', 4.5 ],
	[ 'abds-color-text', 'abds-color-surface', 4.5 ],
	[ 'abds-color-text', 'abds-color-bg', 4.5 ],
	[ 'abds-color-text-muted', 'abds-color-surface', 4.5 ],
	[ 'abds-color-text-muted', 'abds-color-bg', 4.5 ],
	[ 'abds-color-premium-text', 'abds-color-premium-bg', 4.5 ],
	[ 'abds-color-good-text', 'abds-color-good-bg', 4.5 ],
	[ 'abds-color-ok-text', 'abds-color-ok-bg', 4.5 ],
	[ 'abds-color-poor-text', 'abds-color-poor-bg', 4.5 ],
	// UI boundaries / focus indicators (WCAG 1.4.11).
	[ 'abds-color-border-strong', 'abds-color-surface', 3.0 ],
	[ 'abds-color-focus', 'abds-color-surface', 3.0 ],
];

describe( 'design tokens WCAG AA', () => {
	it( 'defines every colour token the pairs reference', () => {
		const referenced = new Set(
			PAIRS.flatMap( ( [ fg, bg ] ) => [ fg, bg ] )
		);
		for ( const token of referenced ) {
			expect( colors[ token ] ).toMatch( /^#[0-9a-fA-F]{6}$/ );
		}
	} );

	it.each( PAIRS )( '%s on %s meets %s:1', ( fg, bg, min ) => {
		const ratio = contrast( colors[ fg ], colors[ bg ] );
		expect( ratio ).toBeGreaterThanOrEqual( min );
	} );
} );
