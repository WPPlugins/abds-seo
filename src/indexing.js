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
import {
	Button,
	CheckboxControl,
	Modal,
	Notice,
	Spinner,
	TabPanel,
	TextareaControl,
} from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { BentoCard } from './shared/bento-card';
import { SaveButton } from './shared/save-button';
import { useSaveStatus } from './shared/use-save-status';
import { RedirectsTab } from './redirects';

/**
 * The Sitemap tab: status, URL count, last-generated time, a link to the
 * live sitemap, and a Regenerate button.
 *
 * @return {JSX.Element} The tab.
 */
function SitemapTab() {
	const [ status, setStatus ] = useState( null );
	const [ saveStatus, runSave ] = useSaveStatus();
	const [ checkAgainStatus, runCheckAgain ] = useSaveStatus();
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

	// 1.6: the explicit re-probe action offered on a check_failed result —
	// distinct from regenerate() above, which only rebuilds the sitemap's
	// XML content and never re-verifies the loopback check. This is the
	// one place a user-initiated click is allowed to wait on the longer
	// retry timeout; nothing here runs on page load.
	const checkAgain = async () => {
		setNotice( null );
		try {
			const fresh = await runCheckAgain( () =>
				apiFetch( {
					path: '/abds-seo/v1/sitemap/check-again',
					method: 'POST',
				} )
			);
			setStatus( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not re-check the sitemap.', 'abds-seo' ),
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

				{ 'not_confirmed' === status.status && (
					<Notice status="warning" isDismissible={ false }>
						{ __(
							"This sitemap could not be confirmed live — WordPress's own built-in sitemap is active instead, so the site is not left without one.",
							'abds-seo'
						) }
					</Notice>
				) }

				{ 'check_failed' === status.status && (
					<Notice status="warning" isDismissible={ false }>
						<p>
							{ status.probe_error
								? sprintf(
										/* translators: %s: the underlying connection error. */
										__(
											"Could not verify this sitemap right now: %s. This doesn't mean it's broken — some hosts block a site from reaching its own address, or the check simply timed out. WordPress's built-in sitemap remains active as a fallback in the meantime.",
											'abds-seo'
										),
										status.probe_error
								  )
								: __(
										"Could not verify this sitemap right now. This doesn't mean it's broken — some hosts block a site from reaching its own address, or the check simply timed out. WordPress's built-in sitemap remains active as a fallback in the meantime.",
										'abds-seo'
								  ) }
						</p>
						<p>
							<Button
								variant="secondary"
								isBusy={ 'saving' === checkAgainStatus }
								disabled={ 'saving' === checkAgainStatus }
								onClick={ checkAgain }
							>
								{ 'saving' === checkAgainStatus
									? __( 'Checking…', 'abds-seo' )
									: __( 'Check again', 'abds-seo' ) }
							</Button>
						</p>
					</Notice>
				) }

				{ status.coverage && (
					<Notice status="warning" isDismissible={ false }>
						<p>
							{ sprintf(
								/* translators: 1: number of published posts and pages, 2: number of those in the sitemap. */
								__(
									'%1$d posts and pages are published, %2$d are in the sitemap.',
									'abds-seo'
								),
								status.coverage.published,
								status.coverage.in_sitemap
							) }
						</p>
						<p>
							{ __(
								'A difference can be intended — for example content you excluded from the sitemap or set to noindex — or come from a setting or plugin that narrows the list, such as a multilingual one. This check only reports that the numbers differ, not why.',
								'abds-seo'
							) }
						</p>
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
 * The Robots.txt tab: the live file's content plus three pure checks
 * (sitemap declared, /wp-admin/ blocked, no site-wide blanket disallow),
 * the same competitor-conflict warning the Sitemap tab shows, and — new —
 * an editor for the plugin's own virtual robots.txt. A physical robots.txt
 * file in the site root always wins the editor argument: WordPress serves
 * that file directly and never calls the `robots_txt` filter this editor
 * relies on, so the field is replaced with an honest warning instead of a
 * form that would silently do nothing.
 *
 * @return {JSX.Element} The tab.
 */
function RobotsTxtTab() {
	const [ data, setData ] = useState( null );
	const [ loadError, setLoadError ] = useState( null );
	const [ draft, setDraft ] = useState( '' );
	const [ saveStatus, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );
	const [ pendingConfirm, setPendingConfirm ] = useState( null );

	const load = useCallback( () => {
		return apiFetch( { path: '/abds-seo/v1/robots-txt' } )
			.then( ( fresh ) => {
				setData( fresh );
				setDraft( fresh.editor.content );
				return fresh;
			} )
			.catch( () => {
				setLoadError( __( 'Could not load robots.txt.', 'abds-seo' ) );
			} );
	}, [] );

	useEffect( () => {
		load();
	}, [ load ] );

	const submit = async ( confirmDisallowAll ) => {
		setNotice( null );
		try {
			const result = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/robots-txt',
					method: 'POST',
					data: {
						content: draft,
						confirm_disallow_all: confirmDisallowAll,
					},
				} )
			);

			if ( result.needs_confirmation ) {
				setPendingConfirm( result );
				return;
			}

			setPendingConfirm( null );
			setData( result );
			setDraft( result.editor.content );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save robots.txt.', 'abds-seo' ),
			} );
		}
	};

	const restoreDefault = async () => {
		setNotice( null );
		try {
			const result = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/robots-txt/restore-default',
					method: 'POST',
				} )
			);
			setData( result );
			setDraft( result.editor.content );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not restore the default.', 'abds-seo' ),
			} );
		}
	};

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
						<pre className="abds-seo-robots-preview">
							{ data.content || __( '(empty file)', 'abds-seo' ) }
						</pre>
					</>
				) }
			</BentoCard>

			<BentoCard span="full" className="abds-seo-bento-card--form">
				<h2>{ __( 'Edit robots.txt', 'abds-seo' ) }</h2>

				{ notice && (
					<Notice
						status={ notice.status }
						isDismissible
						onRemove={ () => setNotice( null ) }
					>
						{ notice.text }
					</Notice>
				) }

				{ data.editor.has_physical_file ? (
					<Notice status="warning" isDismissible={ false }>
						{ sprintf(
							/* translators: %s: absolute filesystem path to the physical robots.txt file. */
							__(
								'A physical robots.txt file exists at %s — WordPress serves that file directly, so changes made here would never take effect. Remove or rename that file to use this editor.',
								'abds-seo'
							),
							data.editor.physical_file_path
						) }
					</Notice>
				) : (
					<>
						<p className="description">
							{ __(
								'A Sitemap: line pointing at this site’s own sitemap is added automatically and is not part of the text below — it can’t be edited away by accident.',
								'abds-seo'
							) }
						</p>

						<TextareaControl
							label={ __( 'robots.txt content', 'abds-seo' ) }
							value={ draft }
							onChange={ setDraft }
							rows={ 12 }
							className="abds-seo-robots-textarea"
							__nextHasNoMarginBottom
						/>

						{ data.editor.hints.length > 0 && (
							<ul className="abds-seo-robots-hints">
								{ data.editor.hints.map( ( hint ) => (
									<li key={ hint }>💡 { hint }</li>
								) ) }
							</ul>
						) }

						<p className="abds-seo-robots-actions">
							<SaveButton
								status={ saveStatus }
								onClick={ () => submit( false ) }
								idleLabel={ __( 'Save changes', 'abds-seo' ) }
								savingLabel={ __( 'Saving…', 'abds-seo' ) }
								savedLabel={ __( 'Saved', 'abds-seo' ) }
							/>{ ' ' }
							<Button
								variant="tertiary"
								disabled={ ! data.editor.has_custom_content }
								onClick={ restoreDefault }
							>
								{ __( 'Restore default', 'abds-seo' ) }
							</Button>
						</p>
					</>
				) }
			</BentoCard>

			{ pendingConfirm && (
				<Modal
					title={ __(
						'This blocks the entire site from crawling',
						'abds-seo'
					) }
					onRequestClose={ () => setPendingConfirm( null ) }
				>
					<p>
						{ __(
							'This robots.txt contains "Disallow: /" under "User-agent: *", which tells every search engine to stop crawling the whole site. This is sometimes intentional — for a staging site, for example — but it will remove the site from search results if it isn’t.',
							'abds-seo'
						) }
					</p>
					<p className="abds-seo-wizard__actions">
						<Button
							variant="tertiary"
							onClick={ () => setPendingConfirm( null ) }
						>
							{ __( 'Cancel', 'abds-seo' ) }
						</Button>
						<Button
							variant="primary"
							isDestructive
							onClick={ () => submit( true ) }
						>
							{ __( 'Save anyway', 'abds-seo' ) }
						</Button>
					</p>
				</Modal>
			) }
		</div>
	);
}

/**
 * M7 free: the IndexNow tab. A toggle (off by default -- see
 * ABDS_SEO_Indexnow_Submitter's own docblock for why), the key file's
 * public URL for reference/troubleshooting, and the recent-submissions
 * log. Wording deliberately makes no promise about Google: IndexNow is a
 * Bing/Yandex/etc. protocol, not something Google's crawler consumes.
 *
 * @return {JSX.Element} The tab.
 */
function IndexNowTab() {
	const [ status, setStatus ] = useState( null );
	const [ saveStatus, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const load = useCallback( () => {
		apiFetch( { path: '/abds-seo/v1/indexnow/status' } )
			.then( setStatus )
			.catch( () =>
				setNotice( {
					status: 'error',
					text: __( 'Could not load IndexNow status.', 'abds-seo' ),
				} )
			);
	}, [] );

	useEffect( () => {
		load();
	}, [ load ] );

	const toggle = async ( enabled ) => {
		setNotice( null );
		try {
			const fresh = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/indexnow/settings',
					method: 'POST',
					data: { enabled },
				} )
			);
			setStatus( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save this setting.', 'abds-seo' ),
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

				<p className="description">
					{ __(
						'IndexNow tells participating search engines (Bing, Yandex, and others that support the protocol) the moment a page is published or updated, instead of waiting for their next crawl. Google discovers pages through this site’s sitemap, not through IndexNow.',
						'abds-seo'
					) }
				</p>

				<CheckboxControl
					__nextHasNoMarginBottom
					label={ __(
						'Notify search engines via IndexNow on publish/update',
						'abds-seo'
					) }
					checked={ status.enabled }
					disabled={ 'saving' === saveStatus }
					onChange={ toggle }
				/>

				<p>
					<strong>{ __( 'Key file', 'abds-seo' ) }</strong>
					{ ': ' }
					<a href={ status.key_url } target="_blank" rel="noreferrer">
						{ status.key_url }
					</a>
				</p>
			</BentoCard>

			<BentoCard span="full" className="abds-seo-bento-card--form">
				<h2>{ __( 'Recent submissions', 'abds-seo' ) }</h2>

				{ 0 === status.log.length && (
					<p className="abds-seo-bento-card__desc">
						{ __( 'No submissions yet.', 'abds-seo' ) }
					</p>
				) }

				{ status.log.length > 0 && (
					<table className="abds-seo-indexnow-log widefat">
						<thead>
							<tr>
								<th>{ __( 'URL', 'abds-seo' ) }</th>
								<th>{ __( 'When', 'abds-seo' ) }</th>
								<th>{ __( 'Result', 'abds-seo' ) }</th>
							</tr>
						</thead>
						<tbody>
							{ status.log.map( ( entry, index ) => (
								<tr
									key={
										entry.url + entry.submitted_at + index
									}
								>
									<td>{ entry.url }</td>
									<td>
										{ new Date(
											entry.submitted_at * 1000
										).toLocaleString() }
									</td>
									<td>
										{ entry.note ? (
											<span
												className="abds-seo-indexnow-log__note"
												title={ entry.note }
											>
												{ '➖ ' }
												{ __( 'Skipped', 'abds-seo' ) }
											</span>
										) : (
											<>
												{ entry.success ? '✅' : '⚠️' }{ ' ' }
												{ entry.response_code || '—' }
											</>
										) }
									</td>
								</tr>
							) ) }
						</tbody>
					</table>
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
		{
			name: 'indexnow',
			title: __( 'IndexNow', 'abds-seo' ),
			render: () => <IndexNowTab />,
		},
		{
			name: 'redirects',
			title: __( 'Redirects', 'abds-seo' ),
			render: () => <RedirectsTab />,
		},
	];

	const tabs = allTabs.filter( ( tab ) => readyTabs.includes( tab.name ) );

	if ( 0 === tabs.length ) {
		return null;
	}

	// admin.php?page=abds-seo-indexing#redirects opens the tab straight away
	// (the notices on the content lists and the audit screen link there).
	const wanted = window.location.hash.replace( '#', '' );
	const initialTabName = tabs.some( ( tab ) => tab.name === wanted )
		? wanted
		: undefined;

	return (
		<TabPanel tabs={ tabs } initialTabName={ initialTabName }>
			{ ( tab ) => tab.render() }
		</TabPanel>
	);
}

const root = document.getElementById( 'abds-seo-indexing-root' );
if ( root ) {
	createRoot( root ).render( <IndexingScreen /> );
}
