/**
 * The Redirects tab of the Indexing screen: redirect rules, the removed-page
 * suggestions, and the 404 log with a "make a redirect" button on every
 * row. All rule validation is the server's (ABDS_SEO_Redirect_Matcher); the
 * messages it returns for a refused rule are shown as they come.
 *
 * @package
 */

import { useCallback, useEffect, useRef, useState } from '@wordpress/element';
import {
	Button,
	CheckboxControl,
	Notice,
	SelectControl,
	Spinner,
	TextControl,
} from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { BentoCard } from './shared/bento-card';

const TYPE_OPTIONS = [
	{ label: __( '301 — moved permanently', 'abds-seo' ), value: '301' },
	{ label: __( '302 — moved temporarily', 'abds-seo' ), value: '302' },
	{
		label: __( '307 — temporary, keeps the method', 'abds-seo' ),
		value: '307',
	},
	{
		label: __( '410 — gone for good, no replacement', 'abds-seo' ),
		value: '410',
	},
];

const EMPTY_FORM = { id: 0, source: '', target: '', type: '301', active: true };

/**
 * Previous/next pager.
 *
 * @param {Object}   props            Props.
 * @param {number}   props.page       Current page (1-based).
 * @param {number}   props.totalPages Number of pages.
 * @param {Function} props.onChange   Called with the new page.
 * @return {JSX.Element|null} The pager, or null for a single page.
 */
function Pager( { page, totalPages, onChange } ) {
	if ( totalPages <= 1 ) {
		return null;
	}

	return (
		<p className="abds-seo-pager">
			<Button
				variant="secondary"
				disabled={ page <= 1 }
				onClick={ () => onChange( page - 1 ) }
			>
				{ __( 'Previous', 'abds-seo' ) }
			</Button>
			<span className="abds-seo-pager__label">
				{ sprintf(
					/* translators: 1: current page, 2: number of pages. */
					__( 'Page %1$d of %2$d', 'abds-seo' ),
					page,
					totalPages
				) }
			</span>
			<Button
				variant="secondary"
				disabled={ page >= totalPages }
				onClick={ () => onChange( page + 1 ) }
			>
				{ __( 'Next', 'abds-seo' ) }
			</Button>
		</p>
	);
}

/**
 * The rule form (add / edit).
 *
 * @param {Object}   props          Props.
 * @param {Object}   props.form     Current values.
 * @param {Function} props.onChange Called with the new values.
 * @param {Function} props.onSave   Save handler.
 * @param {Function} props.onCancel Cancel handler.
 * @param {boolean}  props.busy     Whether a save is running.
 * @param {string}   props.error    Message from the server, if any.
 * @return {JSX.Element} The form.
 */
function RuleForm( { form, onChange, onSave, onCancel, busy, error } ) {
	const set = ( key ) => ( value ) => onChange( { ...form, [ key ]: value } );

	return (
		<BentoCard span="full" className="abds-seo-bento-card--form">
			<h3 className="abds-seo-bento-card__title">
				{ form.id
					? __( 'Edit redirect', 'abds-seo' )
					: __( 'Add a redirect', 'abds-seo' ) }
			</h3>
			{ error && (
				<Notice status="error" isDismissible={ false }>
					{ error }
				</Notice>
			) }
			<TextControl
				label={ __( 'Old address', 'abds-seo' ) }
				help={ __(
					'A path on this site, for example /old-page. End it with /* to cover everything below it (/blog/*). Letters in the path are case-sensitive; a trailing slash and the query string do not matter. Regular expressions are not supported.',
					'abds-seo'
				) }
				value={ form.source }
				onChange={ set( 'source' ) }
			/>
			<SelectControl
				label={ __( 'Type', 'abds-seo' ) }
				value={ String( form.type ) }
				options={ TYPE_OPTIONS }
				onChange={ ( value ) => set( 'type' )( value ) }
			/>
			{ '410' !== String( form.type ) && (
				<TextControl
					label={ __( 'New address', 'abds-seo' ) }
					help={ __(
						'A path such as /new-page, or a full https:// address. If the old address ends in /*, the new one may end in /* as well and receives what the old * matched. The query string of the request is added to it.',
						'abds-seo'
					) }
					value={ form.target }
					onChange={ set( 'target' ) }
				/>
			) }
			<CheckboxControl
				label={ __( 'Active', 'abds-seo' ) }
				checked={ !! form.active }
				onChange={ set( 'active' ) }
			/>
			<p>
				<Button
					variant="primary"
					isBusy={ busy }
					disabled={ busy }
					onClick={ onSave }
				>
					{ __( 'Save redirect', 'abds-seo' ) }
				</Button>{ ' ' }
				{ ( form.id || form.source || form.target ) && (
					<Button variant="tertiary" onClick={ onCancel }>
						{ __( 'Cancel', 'abds-seo' ) }
					</Button>
				) }
			</p>
		</BentoCard>
	);
}

/**
 * The Redirects tab.
 *
 * @return {JSX.Element} The tab.
 */
export function RedirectsTab() {
	const formRef = useRef( null );
	const [ rules, setRules ] = useState( null );
	const [ search, setSearch ] = useState( '' );
	const [ rulesPage, setRulesPage ] = useState( 1 );
	const [ log, setLog ] = useState( null );
	const [ logSort, setLogSort ] = useState( {
		orderby: 'hits',
		order: 'desc',
	} );
	const [ logPage, setLogPage ] = useState( 1 );
	const [ form, setForm ] = useState( EMPTY_FORM );
	const [ formError, setFormError ] = useState( '' );
	const [ busy, setBusy ] = useState( false );
	const [ notice, setNotice ] = useState( null );
	const [ confirmClear, setConfirmClear ] = useState( false );

	const loadRules = useCallback( () => {
		apiFetch( {
			path: `/abds-seo/v1/redirects?page=${ rulesPage }&search=${ encodeURIComponent(
				search
			) }`,
		} )
			.then( setRules )
			.catch( () =>
				setNotice( {
					status: 'error',
					text: __( 'Could not load the redirects.', 'abds-seo' ),
				} )
			);
	}, [ rulesPage, search ] );

	const loadLog = useCallback( () => {
		apiFetch( {
			path: `/abds-seo/v1/not-found?page=${ logPage }&orderby=${ logSort.orderby }&order=${ logSort.order }`,
		} )
			.then( setLog )
			.catch( () =>
				setNotice( {
					status: 'error',
					text: __( 'Could not load the 404 log.', 'abds-seo' ),
				} )
			);
	}, [ logPage, logSort ] );

	useEffect( loadRules, [ loadRules ] );
	useEffect( loadLog, [ loadLog ] );

	const startRule = ( source ) => {
		setForm( { ...EMPTY_FORM, source } );
		setFormError( '' );
		if ( formRef.current ) {
			formRef.current.scrollIntoView( { behavior: 'smooth' } );
		}
	};

	const save = async () => {
		setBusy( true );
		setFormError( '' );
		try {
			await apiFetch( {
				path: form.id
					? `/abds-seo/v1/redirects/${ form.id }`
					: '/abds-seo/v1/redirects',
				method: form.id ? 'PUT' : 'POST',
				data: {
					source: form.source,
					target: form.target,
					type: Number( form.type ),
					active: !! form.active,
				},
			} );
			setForm( EMPTY_FORM );
			setNotice( {
				status: 'success',
				text: __( 'Redirect saved.', 'abds-seo' ),
			} );
			loadRules();
		} catch ( error ) {
			setFormError(
				error?.message ||
					__( 'The rule could not be saved.', 'abds-seo' )
			);
		} finally {
			setBusy( false );
		}
	};

	const act = async ( path, options, okText ) => {
		try {
			await apiFetch( { path: `/abds-seo/v1${ path }`, ...options } );
			if ( okText ) {
				setNotice( { status: 'success', text: okText } );
			}
		} catch ( error ) {
			setNotice( {
				status: 'error',
				text: error?.message || __( 'Request error.', 'abds-seo' ),
			} );
		}
	};

	const toggleActive = async ( rule ) => {
		await act( `/redirects/${ rule.id }`, {
			method: 'PUT',
			data: { active: ! rule.active },
		} );
		loadRules();
	};

	const removeRule = async ( rule ) => {
		await act( `/redirects/${ rule.id }`, { method: 'DELETE' } );
		loadRules();
	};

	const dismissSuggestion = async ( suggestion ) => {
		await act( `/redirects/suggestions/${ suggestion.id }`, {
			method: 'DELETE',
		} );
		loadRules();
	};

	const saveSettings = async ( next ) => {
		await act( '/redirects/settings', { method: 'POST', data: next } );
		loadRules();
		loadLog();
	};

	const sortBy = ( orderby ) => {
		setLogPage( 1 );
		setLogSort( ( current ) => ( {
			orderby,
			order:
				current.orderby === orderby && 'desc' === current.order
					? 'asc'
					: 'desc',
		} ) );
	};

	const sortMark = ( orderby ) => {
		if ( logSort.orderby !== orderby ) {
			return '';
		}

		return 'desc' === logSort.order ? ' ▼' : ' ▲';
	};

	if ( ! rules || ! log ) {
		return <Spinner />;
	}

	return (
		<div className="abds-seo-bento">
			{ notice && (
				<Notice
					status={ notice.status }
					isDismissible
					onRemove={ () => setNotice( null ) }
				>
					{ notice.text }
				</Notice>
			) }

			{ rules.suppressed && (
				<Notice status="warning" isDismissible={ false }>
					{ __(
						'Another SEO plugin is active, so this plugin does not apply redirects or log 404s: the other plugin handles them. Rules you add here are saved but stay inactive until it is switched off.',
						'abds-seo'
					) }
				</Notice>
			) }

			{ rules.suggestions.length > 0 && (
				<BentoCard span="full">
					<h3 className="abds-seo-bento-card__title">
						{ __(
							'Removed pages that may need a redirect',
							'abds-seo'
						) }
					</h3>
					<p className="abds-seo-bento-card__desc">
						{ __(
							'These pages were published and then moved to the trash or deleted. Nothing is redirected until you decide where each should lead.',
							'abds-seo'
						) }
					</p>
					<table className="widefat striped">
						<tbody>
							{ rules.suggestions.map( ( suggestion ) => (
								<tr key={ suggestion.id }>
									<td>
										<strong>{ suggestion.title }</strong>
										<br />
										<code>{ suggestion.path }</code>
									</td>
									<td>
										<Button
											variant="secondary"
											onClick={ () =>
												startRule( suggestion.path )
											}
										>
											{ __(
												'Create redirect',
												'abds-seo'
											) }
										</Button>{ ' ' }
										<Button
											variant="tertiary"
											onClick={ () =>
												dismissSuggestion( suggestion )
											}
										>
											{ __( 'Dismiss', 'abds-seo' ) }
										</Button>
									</td>
								</tr>
							) ) }
						</tbody>
					</table>
				</BentoCard>
			) }

			<div ref={ formRef } style={ { gridColumn: '1 / -1' } }>
				<RuleForm
					form={ form }
					onChange={ setForm }
					onSave={ save }
					onCancel={ () => {
						setForm( EMPTY_FORM );
						setFormError( '' );
					} }
					busy={ busy }
					error={ formError }
				/>
			</div>

			<BentoCard span="full">
				<h3 className="abds-seo-bento-card__title">
					{ __( 'Redirects', 'abds-seo' ) }
				</h3>
				<TextControl
					label={ __( 'Search', 'abds-seo' ) }
					value={ search }
					onChange={ ( value ) => {
						setRulesPage( 1 );
						setSearch( value );
					} }
				/>
				{ 0 === rules.total ? (
					<p className="abds-seo-comparison__empty">
						{ search
							? __(
									'No redirect matches this search.',
									'abds-seo'
							  )
							: __(
									'No redirects yet. Add one above, or start from a missing address in the 404 log below.',
									'abds-seo'
							  ) }
					</p>
				) : (
					<table className="widefat striped">
						<thead>
							<tr>
								<th>{ __( 'Old address', 'abds-seo' ) }</th>
								<th>{ __( 'New address', 'abds-seo' ) }</th>
								<th>{ __( 'Type', 'abds-seo' ) }</th>
								<th>{ __( 'Used', 'abds-seo' ) }</th>
								<th>{ __( 'Last used', 'abds-seo' ) }</th>
								<th>{ __( 'Active', 'abds-seo' ) }</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{ rules.items.map( ( rule ) => (
								<tr key={ rule.id }>
									<td>
										<code>{ rule.source }</code>
									</td>
									<td>
										{ 410 === rule.type ? (
											<em>
												{ __( '(gone)', 'abds-seo' ) }
											</em>
										) : (
											<code>{ rule.target }</code>
										) }
									</td>
									<td>{ rule.type }</td>
									<td>{ rule.hits }</td>
									<td>{ rule.last_hit || '—' }</td>
									<td>
										<CheckboxControl
											label={ __( 'Active', 'abds-seo' ) }
											hideLabelFromVision
											checked={ rule.active }
											onChange={ () =>
												toggleActive( rule )
											}
										/>
									</td>
									<td>
										<Button
											variant="secondary"
											onClick={ () => {
												setForm( {
													id: rule.id,
													source: rule.source,
													target: rule.target,
													type: String( rule.type ),
													active: rule.active,
												} );
												setFormError( '' );
												formRef.current?.scrollIntoView(
													{
														behavior: 'smooth',
													}
												);
											} }
										>
											{ __( 'Edit', 'abds-seo' ) }
										</Button>{ ' ' }
										<Button
											variant="tertiary"
											isDestructive
											onClick={ () => removeRule( rule ) }
										>
											{ __( 'Delete', 'abds-seo' ) }
										</Button>
									</td>
								</tr>
							) ) }
						</tbody>
					</table>
				) }
				<Pager
					page={ rulesPage }
					totalPages={ rules.total_pages }
					onChange={ setRulesPage }
				/>
			</BentoCard>

			<BentoCard span="full">
				<h3 className="abds-seo-bento-card__title">
					{ __( '404 log', 'abds-seo' ) }
				</h3>
				<p className="abds-seo-bento-card__desc">
					{ sprintf(
						/* translators: %d: the largest number of addresses the log keeps. */
						__(
							'Missing addresses that people or tools asked for, with how often. Crawlers that announce themselves, WordPress service addresses and image, script and style files are not recorded. The log keeps at most %d addresses; when it is full the least requested, longest unseen one makes room.',
							'abds-seo'
						),
						log.limit
					) }
				</p>
				<CheckboxControl
					label={ __(
						'Keep a log of missing addresses',
						'abds-seo'
					) }
					checked={ rules.settings.log_enabled }
					onChange={ ( value ) =>
						saveSettings( { log_enabled: value } )
					}
				/>
				<SelectControl
					label={ __( 'Keep at most', 'abds-seo' ) }
					value={ String( rules.settings.log_limit ) }
					options={ [ '100', '500', '1000', '5000', '10000' ].map(
						( n ) => ( {
							label: sprintf(
								/* translators: %s: a number of addresses. */
								__( '%s addresses', 'abds-seo' ),
								n
							),
							value: n,
						} )
					) }
					onChange={ ( value ) =>
						saveSettings( { log_limit: Number( value ) } )
					}
				/>
				{ 0 === log.total ? (
					<p className="abds-seo-comparison__empty">
						{ rules.settings.log_enabled
							? __(
									'No missing addresses recorded yet. They appear here when a visitor asks for a page that does not exist.',
									'abds-seo'
							  )
							: __( 'The log is switched off.', 'abds-seo' ) }
					</p>
				) : (
					<table className="widefat striped">
						<thead>
							<tr>
								<th>{ __( 'Missing address', 'abds-seo' ) }</th>
								<th>
									<Button
										variant="link"
										onClick={ () => sortBy( 'hits' ) }
									>
										{ __( 'Requests', 'abds-seo' ) }
										{ sortMark( 'hits' ) }
									</Button>
								</th>
								<th>
									<Button
										variant="link"
										onClick={ () => sortBy( 'last_seen' ) }
									>
										{ __( 'Last request', 'abds-seo' ) }
										{ sortMark( 'last_seen' ) }
									</Button>
								</th>
								<th>{ __( 'Came from', 'abds-seo' ) }</th>
								<th />
							</tr>
						</thead>
						<tbody>
							{ log.items.map( ( row ) => (
								<tr key={ row.id }>
									<td>
										<code>{ row.path }</code>
									</td>
									<td>
										{ row.hits }
										{ row.hits >= log.frequent && (
											<strong>
												{ ' ' }
												{ __( '(often)', 'abds-seo' ) }
											</strong>
										) }
									</td>
									<td>{ row.last_seen }</td>
									<td>{ row.last_referer || '—' }</td>
									<td>
										<Button
											variant="secondary"
											onClick={ () =>
												startRule( row.path )
											}
										>
											{ __(
												'Make a redirect',
												'abds-seo'
											) }
										</Button>{ ' ' }
										<Button
											variant="tertiary"
											onClick={ async () => {
												await act(
													`/not-found/${ row.id }`,
													{
														method: 'DELETE',
													}
												);
												loadLog();
											} }
										>
											{ __( 'Dismiss', 'abds-seo' ) }
										</Button>
									</td>
								</tr>
							) ) }
						</tbody>
					</table>
				) }
				<Pager
					page={ logPage }
					totalPages={ log.total_pages }
					onChange={ setLogPage }
				/>
				{ log.total > 0 && (
					<p>
						{ ! confirmClear && (
							<Button
								variant="secondary"
								isDestructive
								onClick={ () => setConfirmClear( true ) }
							>
								{ __( 'Clear the log', 'abds-seo' ) }
							</Button>
						) }
						{ confirmClear && (
							<>
								{ __( 'Clear the whole 404 log?', 'abds-seo' ) }{ ' ' }
								<Button
									variant="primary"
									isDestructive
									onClick={ async () => {
										setConfirmClear( false );
										await act(
											'/not-found',
											{ method: 'DELETE' },
											__(
												'The 404 log was cleared.',
												'abds-seo'
											)
										);
										setLogPage( 1 );
										loadLog();
									} }
								>
									{ __( 'Yes, clear it', 'abds-seo' ) }
								</Button>{ ' ' }
								<Button
									variant="tertiary"
									onClick={ () => setConfirmClear( false ) }
								>
									{ __( 'Cancel', 'abds-seo' ) }
								</Button>
							</>
						) }
					</p>
				) }
			</BentoCard>
		</div>
	);
}
