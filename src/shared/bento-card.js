/**
 * A bento card surface: one reusable module over the shared .abds-seo-bento-card
 * CSS (admin/css/admin.css), so every React screen renders the same card style
 * as the plugin's PHP-rendered bento screens (Tools, Plans, Dashboard). Mirrors
 * src/admin.js's own local Card component — pulled out here so
 * search-appearance.js and indexing.js (separate bundles, no shared import
 * between them and admin.js) don't each grow a slightly-drifting copy.
 *
 * Renders a strong title + optional muted description when given; otherwise
 * just wraps the children (e.g. a settings panel that supplies its own
 * heading). `span` picks a grid width variant ('wide' | 'full' | 'hero').
 *
 * @param {Object}      props               Props.
 * @param {string}      [props.title]       Card title.
 * @param {string}      [props.description] Optional muted description.
 * @param {string}      [props.span]        Grid span variant.
 * @param {string}      [props.className]   Extra class names.
 * @param {JSX.Element} props.children      Card body.
 * @return {JSX.Element} The card.
 */
export function BentoCard( { title, description, span, className, children } ) {
	const classes = [
		'abds-seo-bento-card',
		span ? `abds-seo-bento-card--${ span }` : '',
		className || '',
	]
		.filter( Boolean )
		.join( ' ' );

	return (
		<section className={ classes }>
			{ title && (
				<h2 className="abds-seo-bento-card__title">{ title }</h2>
			) }
			{ description && (
				<p className="abds-seo-bento-card__desc">{ description }</p>
			) }
			<div className="abds-seo-bento-card__body">{ children }</div>
		</section>
	);
}
