/**
 * A primary button that visibly cycles idle → saving → saved (see
 * useSaveStatus in ./use-save-status.js and the matching
 * .abds-seo-save-button CSS in admin.css) instead of relying only on a
 * page-level Notice above the form, which is easy to miss when the button
 * itself gave no feedback.
 *
 * @param {Object}                  props             Props.
 * @param {'idle'|'saving'|'saved'} props.status      Current save status.
 * @param {Function}                props.onClick     Click handler.
 * @param {string}                  props.idleLabel   Label while idle, e.g. "Save changes".
 * @param {string}                  props.savingLabel Label while saving, e.g. "Saving…".
 * @param {string}                  props.savedLabel  Label once saved, e.g. "Saved".
 * @param {boolean}                 [props.disabled]  Force-disabled regardless of status
 *                                                    (e.g. the action is genuinely unavailable right now) — keeps the idle
 *                                                    label rather than borrowing the "saving" state to fake it.
 * @return {JSX.Element} The button.
 */
export function SaveButton( {
	status,
	onClick,
	idleLabel,
	savingLabel,
	savedLabel,
	disabled,
} ) {
	let label = idleLabel;
	if ( 'saving' === status ) {
		label = savingLabel;
	} else if ( 'saved' === status ) {
		label = savedLabel;
	}

	return (
		<button
			type="button"
			className={ `button button-primary abds-seo-save-button abds-seo-save-button--${ status }` }
			disabled={ disabled || 'saving' === status }
			onClick={ onClick }
		>
			{ label }
		</button>
	);
}
