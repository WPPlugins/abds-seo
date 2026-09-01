import { truncateToPixelWidth } from './snippet-width';

// Deterministic mocks — not testing real font metrics (that needs a real
// canvas, unavailable in jsdom without the native `canvas` package), only
// the truncation algorithm's own logic against a controllable measure.
const uniformMeasure = ( charWidth ) => ( text ) => text.length * charWidth;

// Some characters "wider" than others, to prove the algorithm doesn't
// assume monospace/uniform character width.
const nonUniformMeasure = ( text ) => {
	const NARROW = new Set( [ 'i', 'l', '.', ' ' ] );
	let width = 0;
	for ( const char of text ) {
		width += NARROW.has( char ) ? 3 : 10;
	}
	return width;
};

describe( 'truncateToPixelWidth', () => {
	it( 'returns the original text unchanged when it already fits', () => {
		const measure = uniformMeasure( 10 );
		const result = truncateToPixelWidth( 'ABDS SEO', 200, measure );

		expect( result ).toEqual( { text: 'ABDS SEO', isTruncated: false } );
	} );

	it( 'returns an empty string unchanged', () => {
		const measure = uniformMeasure( 10 );
		const result = truncateToPixelWidth( '', 100, measure );

		expect( result ).toEqual( { text: '', isTruncated: false } );
	} );

	it( 'truncates and appends an ellipsis when the text is too wide', () => {
		const measure = uniformMeasure( 10 );
		// 20 chars * 10px = 200px, over a 100px budget.
		const result = truncateToPixelWidth( 'A'.repeat( 20 ), 100, measure );

		expect( result.isTruncated ).toBe( true );
		expect( result.text.endsWith( '…' ) ).toBe( true );
		expect( measure( result.text ) ).toBeLessThanOrEqual( 100 );
	} );

	it( 'finds the widest prefix that still fits within the budget', () => {
		const measure = uniformMeasure( 10 );
		// Budget for exactly 9 chars + ellipsis (10 chars) = 100px.
		const result = truncateToPixelWidth( 'A'.repeat( 20 ), 100, measure );

		expect( result.text ).toBe( 'A'.repeat( 9 ) + '…' );
	} );

	it( 'never exceeds the pixel budget even with non-uniform character widths', () => {
		const text =
			'Illustration of a title with mixed-width characters that runs long';
		const result = truncateToPixelWidth( text, 150, nonUniformMeasure );

		expect( result.isTruncated ).toBe( true );
		expect( nonUniformMeasure( result.text ) ).toBeLessThanOrEqual( 150 );
	} );

	it( 'is not truncated when the text exactly matches the budget', () => {
		const measure = uniformMeasure( 10 );
		const result = truncateToPixelWidth( 'A'.repeat( 10 ), 100, measure );

		expect( result ).toEqual( {
			text: 'A'.repeat( 10 ),
			isTruncated: false,
		} );
	} );
} );
