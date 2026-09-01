/**
 * Admin bundle (free): the licence panel, onboarding, and the tier/premium
 * teasers. Every premium panel — the Reports-page ones (rank, local, decay,
 * links, backlinks, competitor, heatmaps, popups) and the Settings-page ones
 * (AI, SERP, GSC, DataForSEO, digest, CRO settings, cabinet) — lives in the
 * abds-seo-pro bundle. Here each premium root gets only an upgrade teaser while
 * its feature is locked (see the mount helpers at the bottom); when a feature
 * is unlocked the Pro bundle renders the real panel into the same root, so
 * exactly one bundle ever calls createRoot() per node.
 */

import {
	createRoot,
	useCallback,
	useEffect,
	useState,
} from '@wordpress/element';
import {
	Button,
	Modal,
	Notice,
	Spinner,
	TextControl,
} from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { findFeature } from './shared/feature-lookup';

/**
 * A compact contextual hint under a settings block's heading: one or two
 * sentences of "what this is and why", with an optional expandable "Детальніше"
 * for the longer explanation — so the short line never becomes a wall of text
 * but the detail is a click away for those who want it.
 *
 * @param {Object} props          Props.
 * @param {string} props.children The short hint (always shown).
 * @param {string} [props.more]   Optional longer detail, revealed on demand.
 * @return {JSX.Element} The hint.
 */
function FieldHint( { children, more } ) {
	const [ open, setOpen ] = useState( false );

	return (
		<div className="abds-seo-field-hint">
			<p className="abds-seo-field-hint__text">{ children }</p>
			{ more && (
				<>
					<Button
						variant="link"
						className="abds-seo-field-hint__toggle"
						onClick={ () => setOpen( ( value ) => ! value ) }
						aria-expanded={ open }
					>
						{ open
							? __( 'Collapse', 'abds-seo' )
							: __( 'Details', 'abds-seo' ) }
					</Button>
					{ open && (
						<p className="abds-seo-field-hint__more">{ more }</p>
					) }
				</>
			) }
		</div>
	);
}

// The site's tier + per-feature presentation data, localized by the admin
// enqueue. Falls back to a safe Free default if it's ever missing.
const LICENSE = ( typeof window !== 'undefined' && window.abdsSeoLicense ) || {
	tier: 'free',
	tierLabel: 'Free',
	features: [],
	settingsUrl: '#',
};

/**
 * Builds a direct link to the license-server buy page for one tier, with
 * that tier, period, and currency already selected on load — every upgrade
 * CTA in the plugin skips the general pricing page and lands straight there,
 * one click away from the pay button (see ABDS_LS_Buy_Controller's
 * ?tier=/?period=/?currency= support).
 *
 * @param {Object} args            Args.
 * @param {string} args.tier       Tier key ('pro' | 'business' | 'agency').
 * @param {string} [args.period]   Billing period, defaults to 'monthly'.
 * @param {string} [args.currency] Currency code, defaults to 'usd'.
 * @param {string} args.content    utm_content value identifying the CTA.
 * @return {string} The buy-page URL.
 */
function buildBuyUrl( {
	tier,
	period = 'monthly',
	currency = 'usd',
	content,
} ) {
	const base = LICENSE.buyUrlBase || 'https://license.abds-seo.com/buy/';
	const qs = [
		[ 'tier', tier ],
		[ 'period', period ],
		[ 'currency', String( currency ).toLowerCase() ],
		[ 'utm_source', 'plugin' ],
		[ 'utm_medium', 'software' ],
		[ 'utm_content', content ],
	]
		.map( ( [ k, v ] ) => `${ k }=${ encodeURIComponent( v ) }` )
		.join( '&' );

	return `${ base }?${ qs }`;
}

// Live (or cached-live, or static-fallback) tier prices, localized only on
// the Plans screen (F1.2: relocated from Settings — see
// ABDS_SEO_Admin::enqueue_assets()) — undefined everywhere else, so every
// reader below tolerates a missing PRICING and simply renders nothing
// rather than throwing.
const PRICING =
	( typeof window !== 'undefined' && window.abdsSeoPricing ) || null;

/**
 * "from $7/mo · ₴299/міс"-style compact price line for a tier, in whichever
 * currencies PRICING actually has monthly prices for. Returns null (render
 * nothing) rather than a partial/misleading string when pricing never
 * loaded or doesn't cover this tier — the locked-feature teaser and the
 * Upgrade panel both already read fine without a price line.
 *
 * @param {string} tier Tier key ('pro' | 'business' | 'agency').
 * @return {string|null} The formatted line, or null.
 */
function priceFromLine( tier ) {
	const entry = PRICING && PRICING.tiers && PRICING.tiers[ tier ];
	if ( ! entry ) {
		return null;
	}

	const parts = [];
	if ( entry.usd && entry.usd.monthly ) {
		parts.push( `$${ entry.usd.monthly }/mo` );
	}
	if ( entry.uah && entry.uah.monthly ) {
		parts.push( `₴${ entry.uah.monthly }/міс` );
	}
	if ( parts.length === 0 ) {
		return null;
	}

	return sprintf(
		/* translators: %s: price(s), e.g. "$7/mo · ₴299/міс". */
		__( 'from %s', 'abds-seo' ),
		parts.join( ' · ' )
	);
}

/**
 * Always-visible current-tier badge with a link to license management.
 *
 * @return {JSX.Element} The indicator.
 */
function TierIndicator() {
	return (
		<div className="abds-seo-tier">
			<span className="abds-seo-tier__label">
				{ __( 'Your plan:', 'abds-seo' ) }
			</span>
			<span
				className={ `abds-seo-tier__badge abds-seo-tier__badge--${ LICENSE.tier }` }
			>
				{ LICENSE.tierLabel }
			</span>
			<a className="abds-seo-tier__link" href={ LICENSE.settingsUrl }>
				{ __( 'Manage license', 'abds-seo' ) }
			</a>
		</div>
	);
}

/**
 * Turns a locked feature into a visible teaser — name, benefit, the tier it
 * needs, and an upgrade link — instead of hiding it. Renders nothing when the
 * feature is available on the current tier (or the key is unknown), so it can be
 * dropped in wherever a premium feature would otherwise just be absent.
 *
 * @param {Object} props         Props.
 * @param {string} props.feature Feature key (from ABDS_SEO_Feature_Map).
 * @return {JSX.Element|null} The teaser, or null when available.
 */
function LockedFeatureNotice( { feature } ) {
	const data = findFeature( feature );
	if ( ! data || data.allowed ) {
		return null;
	}

	const price = priceFromLine( data.required_tier );

	return (
		<div className="abds-seo-locked abds-seo-grid-motif" role="note">
			<div className="abds-seo-locked__head">
				<span className="abds-seo-locked__lock" aria-hidden="true">
					{ '🔒' }
				</span>
				<span className="abds-seo-locked__title">{ data.label }</span>
				<span className="abds-seo-locked__tier">
					{ sprintf(
						/* translators: %s: minimum tier name, e.g. "Business". */
						__( 'Available from %s', 'abds-seo' ),
						data.required_tier_label
					) }
				</span>
			</div>
			<p className="abds-seo-locked__benefit">{ data.benefit }</p>
			{ price && <p className="abds-seo-locked__price">{ price }</p> }
			<a
				className="abds-seo-locked__cta components-button is-primary is-small"
				href={ buildBuyUrl( {
					tier: data.required_tier,
					content: `locked-${ feature }`,
				} ) }
			>
				{ __( 'Upgrade plan', 'abds-seo' ) }
			</a>
		</div>
	);
}

/**
 * The premium overview: every feature the current tier doesn't have, each shown
 * as a teaser — so the user sees the full list of what an upgrade unlocks and
 * why, never a blank space. When everything is already unlocked, a positive
 * confirmation instead.
 *
 * @return {JSX.Element} The panel.
 */
function PremiumFeaturesPanel() {
	const locked = ( LICENSE.features || [] ).filter( ( f ) => ! f.allowed );

	return (
		<div className="abds-seo-premium">
			<h2>{ __( 'Features and plans', 'abds-seo' ) }</h2>
			<TierIndicator />
			{ locked.length === 0 ? (
				<p className="description">
					{ __(
						'All features are active on your plan. Thank you for your support!',
						'abds-seo'
					) }
				</p>
			) : (
				<>
					<p className="description">
						{ __(
							'These features are available on higher plans — here is what they give you:',
							'abds-seo'
						) }
					</p>
					<div className="abds-seo-premium__grid">
						{ locked.map( ( f ) => (
							<LockedFeatureNotice
								key={ f.key }
								feature={ f.key }
							/>
						) ) }
					</div>
				</>
			) }
		</div>
	);
}

/**
 * The Settings screen's full feature catalog (Stage 9.6, Block 3.3): what
 * the Free tier already includes, grouped separately from every Pro
 * feature — so the page reads as "here's everything this plugin does, and
 * here's what you already have," not just a wall of upgrade teasers with
 * no context for what's already unlocked. Reuses LICENSE.features (Pro,
 * already described server-side) and the new LICENSE.freeFeatures (always
 * allowed) — same list shape, no new data plumbing beyond the second array.
 *
 * @return {JSX.Element} The catalog.
 */
function FeatureCatalogPanel() {
	const free = LICENSE.freeFeatures || [];
	const pro = LICENSE.features || [];

	return (
		<div className="abds-seo-catalog">
			<h2>{ __( 'Every feature', 'abds-seo' ) }</h2>
			<p className="description">
				{ __(
					'What this plugin does — included free, and what a paid plan adds.',
					'abds-seo'
				) }
			</p>
			<div className="abds-seo-catalog__group">
				<h3>{ __( 'Included free', 'abds-seo' ) }</h3>
				<ul className="abds-seo-catalog__list">
					{ free.map( ( f ) => (
						<li
							key={ f.key }
							className="abds-seo-catalog__item is-included"
						>
							<span
								className="abds-seo-catalog__icon"
								aria-hidden="true"
							>
								{ '✓' }
							</span>
							<span>
								<strong>{ f.label }</strong>
								<span className="abds-seo-catalog__benefit">
									{ f.benefit }
								</span>
							</span>
						</li>
					) ) }
				</ul>
			</div>
			<div className="abds-seo-catalog__group">
				<h3>{ __( 'Paid plans add', 'abds-seo' ) }</h3>
				<ul className="abds-seo-catalog__list">
					{ pro.map( ( f ) => (
						<li
							key={ f.key }
							className={
								'abds-seo-catalog__item' +
								( f.allowed ? ' is-included' : '' )
							}
						>
							<span
								className="abds-seo-catalog__icon"
								aria-hidden="true"
							>
								{ f.allowed ? '✓' : '🔒' }
							</span>
							<span>
								<strong>{ f.label }</strong>
								<span className="abds-seo-catalog__benefit">
									{ f.benefit }
									{ ! f.allowed && (
										<>
											{ ' ' }
											{ sprintf(
												/* translators: %s: minimum tier name, e.g. "Business". */
												__( '(%s)', 'abds-seo' ),
												f.required_tier_label
											) }
										</>
									) }
								</span>
							</span>
						</li>
					) ) }
				</ul>
			</div>
		</div>
	);
}

// Tier keys in display order, paired with the same brand labels
// ABDS_SEO_Feature_Presentation::TIER_LABELS uses server-side (kept as a
// small local map rather than round-tripping through LICENSE.features,
// since a tier can be the CURRENT tier — with nothing locked under it — and
// still needs a label here).
const UPGRADE_TIERS = [
	{ key: 'pro', label: 'Pro' },
	{ key: 'business', label: 'Business' },
	{ key: 'agency', label: 'Agency' },
];

/**
 * One tier's card in the Upgrade panel: label, price in the panel's currently
 * selected currency, and the features that tier unlocks (reusing
 * LICENSE.features — already-described data, grouped by required_tier — no
 * new PHP needed). The Buy link goes straight to the license server's buy
 * page with this tier and currency already selected — no intermediate
 * pricing page to choose again.
 *
 * @param {Object} props          Props.
 * @param {string} props.tier     Tier key.
 * @param {string} props.label    Tier display label.
 * @param {string} props.currency Selected currency ('usd' | 'uah').
 * @return {JSX.Element} The card.
 */
function UpgradeTierCard( { tier, label, currency } ) {
	const entry = PRICING && PRICING.tiers && PRICING.tiers[ tier ];
	const price = entry && entry[ currency ] && entry[ currency ].monthly;
	const benefits = ( LICENSE.features || [] ).filter(
		( f ) => f.required_tier === tier
	);
	const isCurrent = LICENSE.tier === tier;

	return (
		<div className="abds-seo-upgrade-tier">
			<h3 className="abds-seo-upgrade-tier__label">
				{ label }
				{ isCurrent && (
					<span className="abds-seo-upgrade-tier__current">
						{ __( 'Your plan', 'abds-seo' ) }
					</span>
				) }
			</h3>
			{ price ? (
				<p className="abds-seo-upgrade-tier__price">
					<span>
						{ currency === 'uah'
							? `₴${ price }/міс`
							: `$${ price }/mo` }
					</span>
				</p>
			) : (
				<p className="abds-seo-upgrade-tier__price abds-seo-upgrade-tier__price--unavailable">
					{ __( 'Price unavailable right now', 'abds-seo' ) }
				</p>
			) }
			<ul className="abds-seo-upgrade-tier__benefits">
				{ benefits.map( ( f ) => (
					<li key={ f.key }>{ f.label }</li>
				) ) }
			</ul>
			{ ! isCurrent && (
				<a
					className="components-button is-primary abds-seo-upgrade-tier__cta"
					href={ buildBuyUrl( { tier, currency, content: tier } ) }
				>
					{ __( 'Buy', 'abds-seo' ) }
				</a>
			) }
		</div>
	);
}

/**
 * The Upgrade section every "Upgrade plan" link in the plugin lands on: a
 * currency switcher (when PRICING has more than one), each tier's price in
 * the selected currency, a Buy link straight to the license server's buy
 * page with tier + currency already selected, and a pointer down to the
 * license-key field (LicensePanel, mounted separately just below this in the
 * settings bento) for anyone who already bought. Renders even with no
 * pricing data at all (PRICING null) — every price cell just says so instead
 * of the whole panel disappearing, per the "never break the screen" rule.
 *
 * @return {JSX.Element} The panel.
 */
function UpgradePanel() {
	const availableCurrencies = (
		( PRICING && PRICING.currencies ) || [ 'USD' ]
	).map( ( c ) => c.toLowerCase() );
	const [ currency, setCurrency ] = useState(
		availableCurrencies[ 0 ] || 'usd'
	);

	return (
		<div className="abds-seo-upgrade">
			<h2>{ __( 'Upgrade', 'abds-seo' ) }</h2>
			<p className="description">
				{ __(
					'Pick a plan to unlock premium features on this site.',
					'abds-seo'
				) }
			</p>
			{ availableCurrencies.length > 1 && (
				<div
					className="abds-seo-upgrade__currency"
					role="group"
					aria-label={ __( 'Currency', 'abds-seo' ) }
				>
					{ availableCurrencies.map( ( c ) => (
						<button
							key={ c }
							type="button"
							className="abds-seo-upgrade__currency-btn"
							aria-pressed={ c === currency }
							onClick={ () => setCurrency( c ) }
						>
							{ c.toUpperCase() }
						</button>
					) ) }
				</div>
			) }
			<div className="abds-seo-upgrade__grid">
				{ UPGRADE_TIERS.map( ( t ) => (
					<UpgradeTierCard
						key={ t.key }
						tier={ t.key }
						label={ t.label }
						currency={ currency }
					/>
				) ) }
			</div>
			<p className="abds-seo-upgrade__key-hint">
				{ __(
					'Already purchased? Enter your license key in the card below to activate it on this site.',
					'abds-seo'
				) }
			</p>
			{ PRICING && PRICING.compareUrl && (
				<p className="abds-seo-upgrade__compare">
					<a href={ PRICING.compareUrl }>
						{ __( 'Compare plans in detail →', 'abds-seo' ) }
					</a>
				</p>
			) }
		</div>
	);
}

/**
 * A bento card surface: one reusable module over the shared .abds-seo-bento-card
 * CSS, so React screens and the PHP partials share exactly one card style.
 * Renders a strong title + optional muted description when given; otherwise just
 * wraps the children (e.g. a settings panel that supplies its own heading).
 * `span` picks a grid width variant ('wide' | 'full' | 'hero').
 *
 * @param {Object}      props               Props.
 * @param {string}      [props.title]       Card title.
 * @param {string}      [props.description] Optional muted description.
 * @param {string}      [props.span]        Grid span variant.
 * @param {string}      [props.className]   Extra class names.
 * @param {JSX.Element} props.children      Card body.
 * @return {JSX.Element} The card.
 */
function Card( { title, description, span, className, children } ) {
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

// The wizard's per-user state, localized by the admin enqueue.
const ONBOARDING = ( typeof window !== 'undefined' &&
	window.abdsSeoOnboarding ) || { status: 'pending', step: 0 };

/**
 * Persists the wizard's progress. Best-effort and fire-and-forget: the wizard
 * must never block on a network call, so a failure is swallowed.
 *
 * @param {string} status 'pending' or 'done'.
 * @param {number} step   Last-seen step index.
 * @return {Promise} The (ignored) request promise.
 */
function persistOnboarding( status, step ) {
	return apiFetch( {
		path: '/abds-seo/v1/onboarding',
		method: 'POST',
		data: { status, step },
	} ).catch( () => {} );
}

/**
 * The optional quick-setup wizard. A dismissible modal that walks through what
 * can be connected — each step is purely explanatory ("what it gives"), never a
 * gate: the plugin's base features already work whether or not this is opened,
 * and Skip is always available. Dismissing (finish/skip/close) records "done" so
 * it won't auto-open again.
 *
 * @param {Object}   props         Props.
 * @param {Function} props.onClose Called after the wizard is dismissed.
 * @return {JSX.Element} The modal.
 */
function OnboardingWizard( { onClose } ) {
	const settingsUrl =
		( window.abdsSeoLicense && window.abdsSeoLicense.settingsUrl ) || '#';

	const steps = [
		{
			title: __( 'Welcome to ABDS SEO', 'abds-seo' ),
			benefit: __(
				'Basic content analysis already works — page scanning and hints are available right away, with no setup.',
				'abds-seo'
			),
			note: __(
				'In a minute we will show what else you can connect. Everything is optional — this wizard blocks nothing and can be skipped anytime.',
				'abds-seo'
			),
		},
		{
			title: __( 'AI assistant (BYOK)', 'abds-seo' ),
			benefit: __(
				'Generate and improve titles, descriptions, and content. Works on your own AI provider key.',
				'abds-seo'
			),
			note: __(
				'Optional. The key is yours, you pay the provider directly; ABDS takes no commission. You can connect it in Settings.',
				'abds-seo'
			),
		},
		{
			title: __( 'Search-results data: SERP and DataForSEO', 'abds-seo' ),
			benefit: __(
				'Competitor analysis in search, content gaps, backlinks, and keyword data.',
				'abds-seo'
			),
			note: __(
				'Optional, on your own provider keys. You can add it later in Settings.',
				'abds-seo'
			),
		},
		{
			title: __( 'Google Search Console', 'abds-seo' ),
			benefit: __(
				'Real Google data — clicks, impressions, CTR — to find pages losing traffic.',
				'abds-seo'
			),
			note: __(
				'A free official API (OAuth). Connect it in Settings whenever it is convenient.',
				'abds-seo'
			),
		},
		{
			title: __( 'License key', 'abds-seo' ),
			benefit: __(
				'If you have an ABDS SEO key, enter it to unlock premium features on your plan.',
				'abds-seo'
			),
			note: __(
				'No key? No problem — the free features work without it.',
				'abds-seo'
			),
		},
		{
			title: __( 'Done!', 'abds-seo' ),
			benefit: __(
				'Run the first scan on the dashboard, and connect integrations in Settings anytime.',
				'abds-seo'
			),
			note: __(
				'You can open this wizard again with the button on the dashboard.',
				'abds-seo'
			),
			isSummary: true,
		},
	];

	const [ step, setStep ] = useState(
		Math.min( Math.max( 0, ONBOARDING.step || 0 ), steps.length - 1 )
	);
	const isLast = step === steps.length - 1;
	const current = steps[ step ];

	const finish = () => {
		persistOnboarding( 'done', step );
		onClose();
	};

	const next = () => {
		if ( isLast ) {
			finish();
			return;
		}
		const nextStep = step + 1;
		setStep( nextStep );
		persistOnboarding( 'pending', nextStep );
	};

	const back = () => setStep( ( s ) => Math.max( 0, s - 1 ) );

	// The summary link records "done" before navigating away.
	const goToSettings = async ( event ) => {
		event.preventDefault();
		await persistOnboarding( 'done', step );
		window.location.assign( settingsUrl );
	};

	return (
		<Modal
			title={ __( 'Quick setup for ABDS SEO', 'abds-seo' ) }
			onRequestClose={ finish }
			className="abds-seo-wizard"
		>
			<p className="abds-seo-wizard__progress">
				{ sprintf(
					/* translators: 1: current step number, 2: total steps. */
					__( 'Step %1$d of %2$d', 'abds-seo' ),
					step + 1,
					steps.length
				) }
			</p>
			<h3 className="abds-seo-wizard__title">{ current.title }</h3>
			<p className="abds-seo-wizard__benefit">{ current.benefit }</p>
			{ current.note && (
				<p className="abds-seo-wizard__note">{ current.note }</p>
			) }

			{ current.isSummary && (
				<p>
					<a
						className="components-button is-secondary"
						href={ settingsUrl }
						onClick={ goToSettings }
					>
						{ __( 'Go to settings', 'abds-seo' ) }
					</a>
				</p>
			) }

			<div className="abds-seo-wizard__actions">
				<Button variant="tertiary" onClick={ finish }>
					{ __( 'Skip the wizard', 'abds-seo' ) }
				</Button>
				<div className="abds-seo-wizard__nav">
					{ step > 0 && (
						<Button variant="secondary" onClick={ back }>
							{ __( 'Back', 'abds-seo' ) }
						</Button>
					) }
					<Button variant="primary" onClick={ next }>
						{ isLast
							? __( 'Done', 'abds-seo' )
							: __( 'Next', 'abds-seo' ) }
					</Button>
				</div>
			</div>
		</Modal>
	);
}

/**
 * Hosts the wizard: auto-opens it once (only while still pending) and exposes a
 * "run again" button so it can be reopened any time.
 *
 * @return {JSX.Element} The launcher.
 */
function OnboardingLauncher() {
	const [ open, setOpen ] = useState( ONBOARDING.status !== 'done' );

	return (
		<>
			<Button variant="secondary" onClick={ () => setOpen( true ) }>
				{ __( 'Run the setup wizard', 'abds-seo' ) }
			</Button>
			{ open && <OnboardingWizard onClose={ () => setOpen( false ) } /> }
		</>
	);
}

const LICENSE_STATUS_LABELS = {
	active: __( 'Active', 'abds-seo' ),
	expired: __( 'Expired', 'abds-seo' ),
	revoked: __( 'Revoked', 'abds-seo' ),
	not_found: __( 'Not found', 'abds-seo' ),
	site_limit_reached: __( 'Site limit', 'abds-seo' ),
	none: __( 'Not activated', 'abds-seo' ),
};

/**
 * "Ліцензія ABDS SEO" settings panel — the PRODUCT license, deliberately set
 * apart from the BYOK provider keys below it. Unlike those (the user's own
 * third-party keys, used directly from their site), this key is checked
 * against the ABDS license server; the panel says so, so the two are never
 * confused.
 *
 * @return {JSX.Element} Panel.
 */
function LicensePanel() {
	const [ data, setData ] = useState( null );
	const [ keyInput, setKeyInput ] = useState( '' );
	const [ busy, setBusy ] = useState( false );
	const [ notice, setNotice ] = useState( null );

	const load = useCallback( () => {
		apiFetch( { path: '/abds-seo/v1/license' } )
			.then( setData )
			.catch( () =>
				setNotice( {
					status: 'error',
					text: __(
						'Could not load the license status.',
						'abds-seo'
					),
				} )
			);
	}, [] );

	useEffect( () => {
		load();
	}, [ load ] );

	if ( ! data ) {
		return <Spinner />;
	}

	const activate = async () => {
		setBusy( true );
		setNotice( null );
		try {
			const res = await apiFetch( {
				path: '/abds-seo/v1/license/activate',
				method: 'POST',
				data: { license_key: keyInput.trim() },
			} );
			setData( res );
			setKeyInput( '' );
			setNotice( {
				status: 'success',
				text: __( 'The license has been activated.', 'abds-seo' ),
			} );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not activate the license.', 'abds-seo' ),
			} );
		} finally {
			setBusy( false );
		}
	};

	const deactivate = async () => {
		setBusy( true );
		setNotice( null );
		try {
			const res = await apiFetch( {
				path: '/abds-seo/v1/license',
				method: 'DELETE',
			} );
			setData( res );
			setNotice( {
				status: 'success',
				text: __(
					'The license has been deactivated on this site.',
					'abds-seo'
				),
			} );
		} finally {
			setBusy( false );
		}
	};

	const status = data.status || {};
	const statusName = status.status || 'none';

	return (
		<div>
			<h2>{ __( 'ABDS SEO license', 'abds-seo' ) }</h2>
			<FieldHint
				more={ __(
					'The license key unlocks premium features on your plan (Pro/Business/Agency). It is a separate category from provider keys: the license is with ABDS, while provider keys (AI, SERP, DataForSEO) are your own with their services. Basic content analysis works without a license too.',
					'abds-seo'
				) }
			>
				{ __(
					'This is the license key for the ABDS SEO product itself. It is checked against the ABDS server — unlike the provider keys below (your own keys that work directly from your site).',
					'abds-seo'
				) }
			</FieldHint>

			{ notice && (
				<Notice
					status={ notice.status }
					onRemove={ () => setNotice( null ) }
				>
					{ notice.text }
				</Notice>
			) }

			{ data.has_key ? (
				<>
					<p>
						<strong>{ __( 'Key:', 'abds-seo' ) }</strong>{ ' ' }
						<code>{ data.masked }</code>
					</p>
					<table
						className="widefat striped"
						style={ { maxWidth: '520px' } }
					>
						<tbody>
							<tr>
								<td>{ __( 'Status', 'abds-seo' ) }</td>
								<td>
									<strong>
										{ LICENSE_STATUS_LABELS[ statusName ] ||
											statusName }
									</strong>
								</td>
							</tr>
							{ status.tier && (
								<tr>
									<td>{ __( 'Plan', 'abds-seo' ) }</td>
									<td>{ status.tier }</td>
								</tr>
							) }
							{ status.expires_at && (
								<tr>
									<td>{ __( 'Valid until', 'abds-seo' ) }</td>
									<td>{ status.expires_at }</td>
								</tr>
							) }
							{ typeof status.active_sites === 'number' &&
								typeof status.max_sites === 'number' && (
									<tr>
										<td>{ __( 'Sites', 'abds-seo' ) }</td>
										<td>
											{ `${ status.active_sites } / ${ status.max_sites }` }
										</td>
									</tr>
								) }
							{ status.checked_at && (
								<tr>
									<td>{ __( 'Last check', 'abds-seo' ) }</td>
									<td>{ status.checked_at }</td>
								</tr>
							) }
						</tbody>
					</table>
					<p style={ { marginTop: '12px' } }>
						<Button
							variant="secondary"
							isDestructive
							onClick={ deactivate }
							disabled={ busy }
						>
							{ __( 'Deactivate on this site', 'abds-seo' ) }
						</Button>
					</p>
				</>
			) : (
				<>
					<TextControl
						label={ __( 'License key', 'abds-seo' ) }
						value={ keyInput }
						onChange={ setKeyInput }
						placeholder="ABDS-XXXX-XXXX-XXXX-XXXX"
					/>
					<Button
						variant="primary"
						onClick={ activate }
						disabled={ busy || keyInput.trim() === '' }
					>
						{ __( 'Activate', 'abds-seo' ) }
					</Button>
				</>
			) }
		</div>
	);
}

// The licence panel is the only Settings-page card that stays free; it mounts
// into its own root inside the settings bento.
const licenseRoot = document.getElementById( 'abds-seo-license-root' );
if ( licenseRoot ) {
	createRoot( licenseRoot ).render(
		<Card className="abds-seo-settings-card">
			<LicensePanel />
		</Card>
	);
}

const onboardingRoot = document.getElementById( 'abds-seo-onboarding-root' );
if ( onboardingRoot ) {
	createRoot( onboardingRoot ).render( <OnboardingLauncher /> );
}

const tierRoot = document.getElementById( 'abds-seo-tier-indicator-root' );
if ( tierRoot ) {
	createRoot( tierRoot ).render( <TierIndicator /> );
}

const upgradeRoot = document.getElementById( 'abds-seo-upgrade-root' );
if ( upgradeRoot ) {
	createRoot( upgradeRoot ).render( <UpgradePanel /> );
}

const premiumRoot = document.getElementById( 'abds-seo-premium-root' );
if ( premiumRoot ) {
	createRoot( premiumRoot ).render( <PremiumFeaturesPanel /> );
}

const catalogRoot = document.getElementById( 'abds-seo-feature-catalog-root' );
if ( catalogRoot ) {
	createRoot( catalogRoot ).render( <FeatureCatalogPanel /> );
}

/**
 * Fills a locked Settings-page card with an upgrade teaser wrapped in the same
 * bento card the real panel would use, so the settings grid keeps its shape.
 * Renders nothing when the feature is unlocked — the Pro bundle owns the root
 * then — so exactly one bundle ever calls createRoot() on it.
 *
 * @param {string} id      Root element id.
 * @param {string} feature Feature key (ABDS_SEO_Feature_Map).
 */
function mountSettingsLocked( id, feature ) {
	const el = document.getElementById( id );
	const entry = findFeature( feature );
	if ( el && entry && ! entry.allowed ) {
		createRoot( el ).render(
			<Card className="abds-seo-settings-card">
				<LockedFeatureNotice feature={ feature } />
			</Card>
		);
	}
}

mountSettingsLocked( 'abds-seo-ai-root', 'ai' );
mountSettingsLocked( 'abds-seo-serp-root', 'serp' );
mountSettingsLocked( 'abds-seo-gsc-root', 'gsc' );
mountSettingsLocked( 'abds-seo-dataforseo-root', 'dataforseo' );
mountSettingsLocked( 'abds-seo-digest-root', 'rank_tracking' );
mountSettingsLocked( 'abds-seo-cabinet-root', 'agent_cabinet' );
mountSettingsLocked( 'abds-seo-cro-settings-root', 'cro' );

/**
 * Fills a locked Reports-page root with an upgrade teaser. The Reports partial
 * already wraps each section in its own bento card, so the teaser mounts bare.
 * Renders nothing when the feature is unlocked (the Pro bundle owns the root).
 *
 * @param {string} id      Root element id.
 * @param {string} feature Feature key (ABDS_SEO_Feature_Map).
 */
function mountLockedTeaser( id, feature ) {
	const el = document.getElementById( id );
	const entry = findFeature( feature );
	if ( el && entry && ! entry.allowed ) {
		createRoot( el ).render( <LockedFeatureNotice feature={ feature } /> );
	}
}

mountLockedTeaser( 'abds-seo-rank-tracker-root', 'rank_tracking' );
mountLockedTeaser( 'abds-seo-local-seo-root', 'local_seo' );
mountLockedTeaser( 'abds-seo-decay-root', 'content_decay' );
mountLockedTeaser( 'abds-seo-internal-links-root', 'internal_links' );
mountLockedTeaser( 'abds-seo-backlinks-root', 'dataforseo' );
mountLockedTeaser( 'abds-seo-competitor-root', 'dataforseo' );
mountLockedTeaser( 'abds-seo-cro-heatmap-root', 'cro' );
mountLockedTeaser( 'abds-seo-cro-popups-root', 'popups' );

/**
 * Third design pass: the Dashboard hero's gradient score ring sweeps in and
 * its number counts up on load — the "wow" moment from Mockup B's hero
 * scene (ABDS-SEO-TZ-SCORE-WOW-093.md Task B), same animation identity as
 * src/sidebar.js's ScoreRing (rAF, cubic ease-out, no framework) but a
 * fresh small script rather than that shared React component: the PHP
 * above already renders the ring in its correct FINAL state (real score,
 * zero-JS-safe), so this only needs to rewind it to zero and animate back
 * up — exactly the same "server truth first, JS sweetens it" shape as the
 * checklist confetti just below.
 */
( function () {
	const ring = document.querySelector( '[data-abds-seo-hero-ring]' );
	if ( ! ring ) {
		return;
	}

	const fill = ring.querySelector( '[data-abds-seo-hero-ring-fill]' );
	const valueEl = ring.querySelector( '[data-abds-seo-hero-ring-value]' );
	if ( ! fill || ! valueEl ) {
		return;
	}

	const targetScore = parseInt( ring.dataset.abdsSeoHeroScore, 10 );
	const circumference = parseFloat( ring.dataset.abdsSeoHeroCircumference );
	if ( isNaN( targetScore ) || isNaN( circumference ) ) {
		return;
	}

	if ( window.matchMedia( '(prefers-reduced-motion: reduce)' ).matches ) {
		return;
	}

	fill.style.strokeDashoffset = String( circumference );
	valueEl.textContent = '0';

	const duration = 1200;
	let start = null;

	const tick = function ( now ) {
		if ( null === start ) {
			start = now;
		}
		const t = Math.min( 1, ( now - start ) / duration );
		const eased = 1 - Math.pow( 1 - t, 3 );
		const current = Math.round( targetScore * eased );

		valueEl.textContent = String( current );
		fill.style.strokeDashoffset = String(
			circumference * ( 1 - current / 100 )
		);

		if ( t < 1 ) {
			window.requestAnimationFrame( tick );
		}
	};
	window.requestAnimationFrame( tick );
} )();

/**
 * One-time confetti burst when the Dashboard's onboarding checklist reaches
 * completion — the "finishing onboarding" achievement moment from the
 * owner-approved wow-layer mockup (Task B/C, ABDS-SEO-TZ-SCORE-WOW-093.md).
 * Plain Canvas 2D, no framework — same routine as sidebar.js's
 * useAchievementConfetti() and classic-meta-box.js's burstConfetti(), kept
 * as its own small copy here rather than shared across bundles (this file,
 * src/sidebar.js, and admin/js/classic-meta-box.js are three independent
 * entry points/build targets with no shared-module wiring between them).
 *
 * Dedup is server-side, not localStorage: dashboard-page.php only ever
 * renders `[data-abds-seo-just-completed]` once, the same moment it flips
 * the `abds_seo_onboarding_celebrated` option — unlike the per-post score
 * ring, this is one site-wide milestone, so a real persisted flag is the
 * right amount of engineering here, not client-side dedup.
 */
( function () {
	const justCompletedEl = document.querySelector(
		'[data-abds-seo-just-completed]'
	);
	if ( ! justCompletedEl ) {
		return;
	}

	const reduceMotion = window.matchMedia(
		'(prefers-reduced-motion: reduce)'
	).matches;
	if ( reduceMotion ) {
		return;
	}

	const canvas = justCompletedEl.querySelector( '[data-abds-seo-confetti]' );
	if ( ! canvas ) {
		return;
	}

	const ctx = canvas.getContext( '2d' );
	const width = canvas.width;
	const height = canvas.height;
	const colors = [ '#ffd500', '#005bbb', '#007017' ];
	const originX = width / 2;
	const originY = height * 0.3;
	const particles = [];
	for ( let i = 0; i < 40; i++ ) {
		particles.push( {
			x: originX,
			y: originY,
			vx: ( Math.random() - 0.5 ) * 9,
			vy: ( Math.random() - 1.6 ) * 7,
			size: 3 + Math.random() * 3,
			color: colors[ i % colors.length ],
			life: 1,
		} );
	}

	const frame = function () {
		ctx.clearRect( 0, 0, width, height );
		let alive = false;
		particles.forEach( function ( p ) {
			p.x += p.vx;
			p.y += p.vy;
			p.vy += 0.22;
			p.life -= 0.014;
			if ( p.life > 0 ) {
				alive = true;
				ctx.globalAlpha = Math.max( p.life, 0 );
				ctx.fillStyle = p.color;
				ctx.fillRect( p.x, p.y, p.size, p.size );
			}
		} );
		ctx.globalAlpha = 1;
		if ( alive ) {
			window.requestAnimationFrame( frame );
		}
	};
	window.requestAnimationFrame( frame );
} )();
