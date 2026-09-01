/**
 * Tracks a save button's idle → saving → saved cycle so every Search
 * Appearance/Indexing save action gives the same, real feedback instead of
 * just a page-level notice: the control the user just pressed visibly
 * confirms it heard them (see CSS `.abds-seo-save-button--saved` in
 * admin.css for the transition itself). Reverts to idle on its own after a
 * couple of seconds — the confirmation only needs to be seen once, not
 * linger as a stale "Saved" forever.
 */

import { useCallback, useEffect, useRef, useState } from '@wordpress/element';

const SAVED_DISPLAY_MS = 1600;

/**
 * @return {[('idle'|'saving'|'saved'), (fn: () => Promise<any>) => Promise<any>]}
 *   The current status, and a function that wraps an async save call,
 *   driving the status through the cycle around it. Rejects/throws are
 *   re-thrown after resetting to 'idle' so the caller's own error
 *   handling (a Notice, typically) still runs.
 */
export function useSaveStatus() {
	const [ status, setStatus ] = useState( 'idle' );
	const timeoutRef = useRef( null );

	useEffect( () => {
		return () => {
			if ( timeoutRef.current ) {
				clearTimeout( timeoutRef.current );
			}
		};
	}, [] );

	const run = useCallback( async ( fn ) => {
		setStatus( 'saving' );
		try {
			const result = await fn();
			setStatus( 'saved' );
			timeoutRef.current = setTimeout(
				() => setStatus( 'idle' ),
				SAVED_DISPLAY_MS
			);
			return result;
		} catch ( err ) {
			setStatus( 'idle' );
			throw err;
		}
	}, [] );

	return [ status, run ];
}
