/**
 * Indexing screen (R2): a client-side-tabbed React screen, its own
 * dedicated entry point — see ABDS_SEO_Admin::enqueue_assets()'s
 * indexing_page_hook-gated enqueue, same reasoning as search-appearance.js.
 *
 * Tabs ship one per R2 build step (Sitemap first); the tab bar only ever
 * renders tabs the server's abdsSeoIndexing.tabs list says are ready (§104)
 * — see that class's own docblock note on the localized array.
 */

import {
	createRoot,
	useCallback,
	useEffect,
	useState,
} from '@wordpress/element';
import { Notice, Spinner, TabPanel } from '@wordpress/components';
import { __ } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { BentoCard } from './shared/bento-card';
import { SaveButton } from './shared/save-button';
import { useSaveStatus } from './shared/use-save-status';

/**
 * The Sitemap tab: status, URL count, last-generated time, a link to the
 * live sitemap, and a Regenerate button.
 *
 * @return {JSX.Element} The tab.
 */
function SitemapTab() {
	const [ status, setStatus ] = useState( null );
	const [ saveStatus, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const load = useCallback( () => {
		apiFetch( { path: '/abds-seo/v1/sitemap/status' } )
			.then( setStatus )
			.catch( () =>
				setNotice( {
					status: 'error',
					text: __( 'Could not load sitemap status.', 'abds-seo' ),
				} )
			);
	}, [] );

	useEffect( () => {
		load();
	}, [ load ] );

	const regenerate = async () => {
		setNotice( null );
		try {
			const fresh = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/sitemap/regenerate',
					method: 'POST',
				} )
			);
			setStatus( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not regenerate the sitemap.', 'abds-seo' ),
			} );
		}
	};

	if ( ! status ) {
		return <Spinner />;
	}

	return (
		<div className="abds-seo-bento">
			<BentoCard span="full" className="abds-seo-bento-card--form">
				{ notice && (
					<Notice
						status={ notice.status }
						isDismissible
						onRemove={ () => setNotice( null ) }
					>
						{ notice.text }
					</Notice>
				) }

				{ 'suppressed' === status.status && (
					<Notice status="warning" isDismissible={ false }>
						{ __(
							"A competing SEO plugin is active — this sitemap is switched off; the other plugin's own sitemap (if any) is in effect instead.",
							'abds-seo'
						) }
					</Notice>
				) }

				<p>
					<strong>{ __( 'Sitemap URL', 'abds-seo' ) }</strong>
					{ ': ' }
					<a
						href={ status.sitemap_url }
						target="_blank"
						rel="noreferrer"
					>
						{ status.sitemap_url }
					</a>
				</p>

				<p>
					<strong>{ __( 'URLs included', 'abds-seo' ) }</strong>
					{ ': ' }
					{ status.url_count }
				</p>

				<p>
					<strong>{ __( 'Last generated', 'abds-seo' ) }</strong>
					{ ': ' }
					{ status.last_generated
						? new Date(
								status.last_generated * 1000
						  ).toLocaleString()
						: __( 'Not yet generated', 'abds-seo' ) }
				</p>

				<p>
					<SaveButton
						status={ saveStatus }
						disabled={ 'suppressed' === status.status }
						onClick={ regenerate }
						idleLabel={ __( 'Regenerate now', 'abds-seo' ) }
						savingLabel={ __( 'Regenerating…', 'abds-seo' ) }
						savedLabel={ __( 'Regenerated', 'abds-seo' ) }
					/>
				</p>
			</BentoCard>
		</div>
	);
}

/**
 * The Robots.txt tab: view-only (F2.7 free tier is read-only at the API
 * level too, not just the UI) — the live file's content plus three pure
 * checks (sitemap declared, /wp-admin/ blocked, no site-wide blanket
 * disallow), and the same competitor-conflict warning the Sitemap tab
 * shows.
 *
 * @return {JSX.Element} The tab.
 */
function RobotsTxtTab() {
	const [ data, setData ] = useState( null );
	const [ loadError, setLoadError ] = useState( null );

	useEffect( () => {
		apiFetch( { path: '/abds-seo/v1/robots-txt' } )
			.then( setData )
			.catch( () =>
				setLoadError( __( 'Could not load robots.txt.', 'abds-seo' ) )
			);
	}, [] );

	if ( loadError ) {
		return (
			<Notice status="error" isDismissible={ false }>
				{ loadError }
			</Notice>
		);
	}

	if ( ! data ) {
		return <Spinner />;
	}

	return (
		<div className="abds-seo-bento">
			<BentoCard span="full" className="abds-seo-bento-card--form">
				{ data.has_active_competitor && (
					<Notice status="warning" isDismissible={ false }>
						{ __(
							"A competing SEO plugin is active — this plugin's own sitemap is switched off, which affects the sitemap-declared check below.",
							'abds-seo'
						) }
					</Notice>
				) }

				{ data.fetch_error && (
					<Notice status="error" isDismissible={ false }>
						{ data.fetch_error }
					</Notice>
				) }

				{ ! data.fetch_error && (
					<>
						<ul>
							<li>
								{ data.checks.sitemap_declared ? '✅' : '⚠️' }{ ' ' }
								{ __(
									'Sitemap declared in robots.txt',
									'abds-seo'
								) }
							</li>
							<li>
								{ data.checks.wp_admin_blocked_appropriately
									? '✅'
									: '⚠️' }{ ' ' }
								{ __( '/wp-admin/ disallowed', 'abds-seo' ) }
							</li>
							<li>
								{ data.checks.critical_disallow_all
									? '🛑'
									: '✅' }{ ' ' }
								{ data.checks.critical_disallow_all
									? __(
											'Critical: a blanket Disallow: / blocks the entire site from crawling',
											'abds-seo'
									  )
									: __(
											'No site-wide blanket disallow',
											'abds-seo'
									  ) }
							</li>
						</ul>

						<p>
							<strong>
								{ __( 'Live content', 'abds-seo' ) }
							</strong>
						</p>
						<pre
							style={ {
								background: 'var(--abds-color-bg)',
								border: '1px solid var(--abds-color-border)',
								borderRadius: 'var(--abds-radius-card)',
								padding: 'var(--abds-space-4)',
								overflow: 'auto',
							} }
						>
							{ data.content || __( '(empty file)', 'abds-seo' ) }
						</pre>
					</>
				) }
			</BentoCard>
		</div>
	);
}

/**
 * The screen shell: renders a TabPanel whose tab list is restricted to
 * abdsSeoIndexing.tabs.
 *
 * @return {JSX.Element} The screen.
 */
function IndexingScreen() {
	const readyTabs = window.abdsSeoIndexing?.tabs || [];

	const allTabs = [
		{
			name: 'sitemap',
			title: __( 'Sitemap', 'abds-seo' ),
			render: () => <SitemapTab />,
		},
		{
			name: 'robots_txt',
			title: __( 'Robots.txt', 'abds-seo' ),
			render: () => <RobotsTxtTab />,
		},
	];

	const tabs = allTabs.filter( ( tab ) => readyTabs.includes( tab.name ) );

	if ( 0 === tabs.length ) {
		return null;
	}

	return <TabPanel tabs={ tabs }>{ ( tab ) => tab.render() }</TabPanel>;
}

const root = document.getElementById( 'abds-seo-indexing-root' );
if ( root ) {
	createRoot( root ).render( <IndexingScreen /> );
}
