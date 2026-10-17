import { pathMatches } from './block-match';

describe( 'pathMatches', () => {
	it( 'matches identical positions', () => {
		expect( pathMatches( [ 0, 2 ], [ 0, 2 ] ) ).toBe( true );
		expect( pathMatches( [], [] ) ).toBe( true );
	} );

	it( 'does not match different positions or depths', () => {
		expect( pathMatches( [ 0, 2 ], [ 0, 3 ] ) ).toBe( false );
		expect( pathMatches( [ 0 ], [ 0, 0 ] ) ).toBe( false );
	} );

	it( 'never throws and never matches when the recommendation has no block_path', () => {
		expect( pathMatches( [ 0 ], undefined ) ).toBe( false );
		expect( pathMatches( [ 0 ], null ) ).toBe( false );
		expect( pathMatches( undefined, [ 0 ] ) ).toBe( false );
	} );
} );
