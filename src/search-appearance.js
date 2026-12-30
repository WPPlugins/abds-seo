/**
 * Search Appearance screen (R2): a client-side-tabbed React screen. Its own
 * dedicated entry point (not folded into admin.js, which already carries
 * unrelated license/onboarding/premium-teaser concerns loaded on every
 * plugin admin page) — see ABDS_SEO_Admin::enqueue_assets()'s
 * search_appearance_page_hook-gated enqueue.
 *
 * Tabs ship one per R2 build step (Global first); the tab bar only ever
 * renders tabs the server's abdsSeoSearchAppearance.tabs list says are
 * ready, so a mid-development state can never show an empty/dead tab
 * (§104) — see that class's own docblock note on the localized array.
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
	Notice,
	SelectControl,
	Spinner,
	TabPanel,
	TextControl,
	TextareaControl,
} from '@wordpress/components';
import { __, sprintf } from '@wordpress/i18n';
import apiFetch from '@wordpress/api-fetch';
import { BentoCard } from './shared/bento-card';
import { SaveButton } from './shared/save-button';
import { useSaveStatus } from './shared/use-save-status';

/**
 * Opens the WordPress media modal and reports the chosen image.
 *
 * @param {Function} onSelect Called with { id, url }.
 */
function pickImage( onSelect ) {
	if ( ! window.wp?.media ) {
		return;
	}
	const frame = window.wp.media( {
		title: __( 'Choose an image', 'abds-seo' ),
		button: { text: __( 'Use this image', 'abds-seo' ) },
		library: { type: 'image' },
		multiple: false,
	} );
	frame.on( 'select', () => {
		const attachment = frame.state().get( 'selection' ).first().toJSON();
		onSelect( { id: attachment.id, url: attachment.url } );
	} );
	frame.open();
}

/**
 * The stored profile links (a list) as the one-per-line text the textarea edits.
 *
 * @param {Array|string|undefined} profiles Stored value.
 * @return {string} Text.
 */
function profilesToText( profiles ) {
	return Array.isArray( profiles ) ? profiles.join( '\n' ) : profiles || '';
}

/**
 * The Global tab: site-wide title separator/templates, default robots,
 * default OG image, and the organization or person the structured data
 * describes.
 *
 * @param {Object}   props          Props.
 * @param {Object}   props.settings The 'global' slice of the settings snapshot.
 * @param {Object}   props.defaults What empty organization fields fall back to (site name, theme logo).
 * @param {Function} props.onSaved  Called with the fresh full snapshot after a successful save.
 * @return {JSX.Element} The tab.
 */
function GlobalTab( { settings, defaults, onSaved } ) {
	const [ form, setForm ] = useState( {
		...settings,
		schema_entity: settings.schema_entity || 'organization',
		org_name: settings.org_name || '',
		org_logo: settings.org_logo || 0,
		org_profiles: profilesToText( settings.org_profiles ),
	} );
	const [ logoUrl, setLogoUrl ] = useState( defaults?.logo_url || '' );
	const [ status, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const field = ( key ) => ( value ) =>
		setForm( ( prev ) => ( { ...prev, [ key ]: value } ) );

	const save = async () => {
		setNotice( null );
		try {
			const fresh = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/search-appearance/settings/global',
					method: 'POST',
					data: form,
				} )
			);
			onSaved( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save these settings.', 'abds-seo' ),
			} );
		}
	};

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

				<TextControl
					label={ __( 'Title separator', 'abds-seo' ) }
					help={ __(
						'Used between the page title and the site name, e.g. "Post Title - Site Name".',
						'abds-seo'
					) }
					value={ form.title_separator }
					onChange={ field( 'title_separator' ) }
				/>

				<TextControl
					label={ __( 'Title template', 'abds-seo' ) }
					help={ __(
						'Variables: {{title}} {{sep}} {{site_name}}. Leave blank to use the default "Post Title {{sep}} Site Name" shape.',
						'abds-seo'
					) }
					value={ form.title_template }
					onChange={ field( 'title_template' ) }
				/>

				<TextControl
					label={ __( 'Description template', 'abds-seo' ) }
					help={ __(
						"Same variables as the title template. Leave blank to derive the description from each page's excerpt/content instead.",
						'abds-seo'
					) }
					value={ form.description_template }
					onChange={ field( 'description_template' ) }
				/>

				<TextControl
					label={ __( 'Description length', 'abds-seo' ) }
					help={ __(
						'Longest description built automatically from the template, excerpt, content or category description, in characters (50–320). A description you write yourself is not cut.',
						'abds-seo'
					) }
					type="number"
					min={ 50 }
					max={ 320 }
					value={ form.description_max ?? 155 }
					onChange={ field( 'description_max' ) }
				/>

				<SelectControl
					label={ __( 'Default robots', 'abds-seo' ) }
					help={ __(
						'Applies to pages with no more specific policy from a Content Type, Taxonomy, or Archive setting.',
						'abds-seo'
					) }
					value={ form.default_robots }
					options={ [
						{
							label: __( 'Index, Follow', 'abds-seo' ),
							value: 'index,follow',
						},
						{
							label: __( 'Noindex, Follow', 'abds-seo' ),
							value: 'noindex,follow',
						},
						{
							label: __( 'Index, Nofollow', 'abds-seo' ),
							value: 'index,nofollow',
						},
						{
							label: __( 'Noindex, Nofollow', 'abds-seo' ),
							value: 'noindex,nofollow',
						},
					] }
					onChange={ field( 'default_robots' ) }
				/>

				<h3>{ __( 'Organization or person', 'abds-seo' ) }</h3>
				<p className="description">
					{ __(
						'Who stands behind the site in your structured data. One entity per site, shared by every page.',
						'abds-seo'
					) }
				</p>

				<SelectControl
					label={ __( 'This site represents', 'abds-seo' ) }
					value={ form.schema_entity }
					options={ [
						{
							label: __( 'An organization', 'abds-seo' ),
							value: 'organization',
						},
						{
							label: __( 'A person', 'abds-seo' ),
							value: 'person',
						},
					] }
					onChange={ field( 'schema_entity' ) }
				/>

				<TextControl
					label={ __( 'Name', 'abds-seo' ) }
					help={ sprintf(
						/* translators: %s: the site name used when this field is empty. */
						__(
							'Leave blank to use the site name (%s).',
							'abds-seo'
						),
						defaults?.site_name || ''
					) }
					value={ form.org_name }
					onChange={ field( 'org_name' ) }
				/>

				<div
					className="abds-seo-schema-logo"
					style={ { margin: '16px 0' } }
				>
					<strong>
						{ 'person' === form.schema_entity
							? __( 'Photo', 'abds-seo' )
							: __( 'Logo', 'abds-seo' ) }
					</strong>
					<div>
						{ ( logoUrl ||
							( ! form.org_logo &&
								defaults?.theme_logo_url ) ) && (
							<img
								src={ logoUrl || defaults.theme_logo_url }
								alt=""
								style={ { maxWidth: 160, maxHeight: 80 } }
							/>
						) }
					</div>
					{ ! form.org_logo && defaults?.theme_logo_url && (
						<p className="description">
							{ __(
								"No image chosen — the theme's logo is used.",
								'abds-seo'
							) }
						</p>
					) }
					<Button
						variant="secondary"
						disabled={ ! window.wp?.media }
						onClick={ () =>
							pickImage( ( picked ) => {
								setLogoUrl( picked.url );
								field( 'org_logo' )( picked.id );
							} )
						}
					>
						{ form.org_logo
							? __( 'Change image', 'abds-seo' )
							: __( 'Choose image', 'abds-seo' ) }
					</Button>
					{ !! form.org_logo && (
						<Button
							variant="tertiary"
							onClick={ () => {
								setLogoUrl( '' );
								field( 'org_logo' )( 0 );
							} }
						>
							{ __( 'Remove', 'abds-seo' ) }
						</Button>
					) }
				</div>

				<TextareaControl
					label={ __( 'Profile links', 'abds-seo' ) }
					help={ __(
						'One address per line: social profiles, Wikipedia, Google Business Profile. Only http(s) addresses are kept.',
						'abds-seo'
					) }
					rows={ 4 }
					value={ form.org_profiles }
					onChange={ field( 'org_profiles' ) }
				/>

				<p>
					<SaveButton
						status={ status }
						onClick={ save }
						idleLabel={ __( 'Save changes', 'abds-seo' ) }
						savingLabel={ __( 'Saving…', 'abds-seo' ) }
						savedLabel={ __( 'Saved', 'abds-seo' ) }
					/>
				</p>
			</BentoCard>
		</div>
	);
}

// Mirrors ABDS_SEO_Schema_Validator::default_page_type(): a static page is a
// WebPage unless chosen otherwise, everything else an Article.
const defaultSchemaType = ( postType ) =>
	'page' === postType ? 'WebPage' : 'Article';

const SCHEMA_TYPE_LABELS = {
	Article: __( 'Article', 'abds-seo' ),
	NewsArticle: __( 'News article', 'abds-seo' ),
	BlogPosting: __( 'Blog posting', 'abds-seo' ),
	WebPage: __( 'Web page', 'abds-seo' ),
	AboutPage: __( 'About page', 'abds-seo' ),
	ContactPage: __( 'Contact page', 'abds-seo' ),
	CollectionPage: __( 'Collection page', 'abds-seo' ),
	ItemPage: __( 'Item page', 'abds-seo' ),
};

const SUPPORTED_SCHEMA_TYPES = Object.keys( SCHEMA_TYPE_LABELS );

/**
 * Options of the schema-type select for one content type: the first, empty
 * value is "the default for this type" (labelled with what it resolves to),
 * then every other supported type.
 *
 * @param {string} postType Post type slug.
 * @return {Array<{label: string, value: string}>} Select options.
 */
function schemaTypeOptions( postType ) {
	const fallback = defaultSchemaType( postType );
	return [
		{
			label: sprintf(
				/* translators: %s: the schema type used when nothing else is chosen (e.g. Article). */
				__( '%s (default)', 'abds-seo' ),
				SCHEMA_TYPE_LABELS[ fallback ]
			),
			value: '',
		},
		...SUPPORTED_SCHEMA_TYPES.filter( ( type ) => type !== fallback ).map(
			( type ) => ( { label: SCHEMA_TYPE_LABELS[ type ], value: type } )
		),
	];
}

const TRI_STATE_TO_SELECT = ( value ) => {
	if ( true === value ) {
		return '1';
	}
	if ( false === value ) {
		return '0';
	}
	return '';
};

const SELECT_TO_TRI_STATE = ( value ) => {
	if ( '1' === value ) {
		return true;
	}
	if ( '0' === value ) {
		return false;
	}
	return null;
};

/**
 * One row of the Content Types/Taxonomies tabs: a single post type or
 * taxonomy's Type-layer policy. Index/"in sitemap" are tri-state selects
 * (Inherit from Global/Index/Noindex) since `null` genuinely means
 * something different from `false` in the Policy Engine cascade — see
 * ABDS_SEO_Policy_Engine::resolve_from_raw()'s docblock.
 *
 * Saves independently per row (its own REST call), matching the REST
 * layer's one-type(-or-taxonomy)-per-request design — there is no
 * "save all" batch endpoint.
 *
 * @param {Object}            props                Props.
 * @param {string}            props.itemKey        Post-type or taxonomy slug.
 * @param {string}            props.label          Human-readable label.
 * @param {Object}            props.savedSettings  This item's currently stored settings sub-object.
 * @param {'type'|'taxonomy'} props.kind           Which REST bucket this row belongs to.
 * @param {boolean}           props.showSchemaType Whether to render the schema-type select (post types only).
 * @param {Function}          props.onSaved        Called with the fresh full snapshot after a successful save.
 * @return {JSX.Element} The row.
 */
function TypeLevelRow( {
	itemKey,
	label,
	savedSettings,
	kind,
	showSchemaType,
	onSaved,
} ) {
	const [ form, setForm ] = useState( {
		index: savedSettings.index ?? null,
		in_sitemap: savedSettings.in_sitemap ?? null,
		schema_type: savedSettings.schema_type || '',
		title_template: savedSettings.title_template || '',
		description_template: savedSettings.description_template || '',
		seo_analysis_enabled: savedSettings.seo_analysis_enabled !== false,
	} );
	const [ status, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const field = ( key ) => ( value ) =>
		setForm( ( prev ) => ( { ...prev, [ key ]: value } ) );

	const save = async () => {
		setNotice( null );
		try {
			const path =
				'type' === kind
					? `/abds-seo/v1/search-appearance/settings/type/${ itemKey }`
					: `/abds-seo/v1/search-appearance/settings/taxonomy/${ itemKey }`;
			const fresh = await runSave( () =>
				apiFetch( {
					path,
					method: 'POST',
					data: form,
				} )
			);
			onSaved( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save this item.', 'abds-seo' ),
			} );
		}
	};

	return (
		<BentoCard title={ label }>
			{ notice && (
				<Notice
					status={ notice.status }
					isDismissible
					onRemove={ () => setNotice( null ) }
				>
					{ notice.text }
				</Notice>
			) }

			<SelectControl
				label={ __( 'Index', 'abds-seo' ) }
				value={ TRI_STATE_TO_SELECT( form.index ) }
				options={ [
					{
						label: __( 'Inherit from Global', 'abds-seo' ),
						value: '',
					},
					{ label: __( 'Index', 'abds-seo' ), value: '1' },
					{ label: __( 'Noindex', 'abds-seo' ), value: '0' },
				] }
				onChange={ ( value ) =>
					field( 'index' )( SELECT_TO_TRI_STATE( value ) )
				}
			/>

			<SelectControl
				label={ __( 'In sitemap', 'abds-seo' ) }
				value={ TRI_STATE_TO_SELECT( form.in_sitemap ) }
				options={ [
					{
						label: __( 'Inherit from Global', 'abds-seo' ),
						value: '',
					},
					{ label: __( 'Include', 'abds-seo' ), value: '1' },
					{ label: __( 'Exclude', 'abds-seo' ), value: '0' },
				] }
				onChange={ ( value ) =>
					field( 'in_sitemap' )( SELECT_TO_TRI_STATE( value ) )
				}
			/>

			{ showSchemaType && (
				<SelectControl
					label={ __( 'Schema type', 'abds-seo' ) }
					help={ __(
						"Printed in this type's structured data. Page types (Web page, About page…) leave out the author and dates, which only articles have.",
						'abds-seo'
					) }
					value={ form.schema_type }
					options={
						! form.schema_type ||
						SUPPORTED_SCHEMA_TYPES.includes( form.schema_type )
							? schemaTypeOptions( itemKey )
							: [
									...schemaTypeOptions( itemKey ),
									{
										label: sprintf(
											/* translators: 1: a schema type saved earlier that is no longer supported, 2: the type printed instead. */
											__(
												'%1$s (not supported — %2$s is used)',
												'abds-seo'
											),
											form.schema_type,
											SCHEMA_TYPE_LABELS[
												defaultSchemaType( itemKey )
											]
										),
										value: form.schema_type,
									},
							  ]
					}
					onChange={ field( 'schema_type' ) }
				/>
			) }

			<TextControl
				label={ __( 'Title template', 'abds-seo' ) }
				help={ __(
					'Leave blank to use the Global title template.',
					'abds-seo'
				) }
				value={ form.title_template }
				onChange={ field( 'title_template' ) }
			/>

			<TextControl
				label={ __( 'Description template', 'abds-seo' ) }
				help={ __(
					'Leave blank to use the Global description template.',
					'abds-seo'
				) }
				value={ form.description_template }
				onChange={ field( 'description_template' ) }
			/>

			<CheckboxControl
				label={ __( 'Run SEO analysis for this content', 'abds-seo' ) }
				help={ __(
					'Recorded now; the SEO audit does not yet honor this switch.',
					'abds-seo'
				) }
				checked={ form.seo_analysis_enabled }
				onChange={ field( 'seo_analysis_enabled' ) }
			/>

			<p>
				<SaveButton
					status={ status }
					onClick={ save }
					idleLabel={ __( 'Save changes', 'abds-seo' ) }
					savingLabel={ __( 'Saving…', 'abds-seo' ) }
					savedLabel={ __( 'Saved', 'abds-seo' ) }
				/>
			</p>
		</BentoCard>
	);
}

/**
 * The Content Types tab: one TypeLevelRow per public post type.
 *
 * @param {Object}   props          Props.
 * @param {Object}   props.snapshot Full settings snapshot.
 * @param {Function} props.onSaved  Called with the fresh full snapshot after a row saves.
 * @return {JSX.Element} The tab.
 */
function ContentTypesTab( { snapshot, onSaved } ) {
	return (
		<div className="abds-seo-bento">
			{ Object.entries( snapshot.post_types ).map(
				( [ slug, label ] ) => (
					<TypeLevelRow
						key={ slug }
						itemKey={ slug }
						label={ label }
						kind="type"
						showSchemaType
						savedSettings={ snapshot.type_settings[ slug ] || {} }
						onSaved={ onSaved }
					/>
				)
			) }
		</div>
	);
}

/**
 * The Taxonomies tab: one TypeLevelRow per public taxonomy. No schema-type
 * select — the D2 schema decision scopes that to Content Types only.
 *
 * @param {Object}   props          Props.
 * @param {Object}   props.snapshot Full settings snapshot.
 * @param {Function} props.onSaved  Called with the fresh full snapshot after a row saves.
 * @return {JSX.Element} The tab.
 */
function TaxonomiesTab( { snapshot, onSaved } ) {
	return (
		<div className="abds-seo-bento">
			{ Object.entries( snapshot.taxonomies ).map(
				( [ slug, label ] ) => (
					<TypeLevelRow
						key={ slug }
						itemKey={ slug }
						label={ label }
						kind="taxonomy"
						showSchemaType={ false }
						savedSettings={
							snapshot.taxonomy_settings[ slug ] || {}
						}
						onSaved={ onSaved }
					/>
				)
			) }
		</div>
	);
}

/**
 * The Archives tab: Author Archive (tri-state — the recommendation itself
 * is dynamic, computed server-side from ABDS_SEO_Author_Count, see
 * ABDS_SEO_Policy_Engine::author_archive_settings()), Date Archive, and
 * Search Results. Saves via the shared /settings/archives route, sending
 * only this tab's three fields.
 *
 * @param {Object}   props                      Props.
 * @param {Object}   props.archiveSettings      snapshot.archive_settings.
 * @param {number}   props.publishedAuthorCount snapshot.published_author_count.
 * @param {Function} props.onSaved              Called with the fresh full snapshot after a successful save.
 * @return {JSX.Element} The tab.
 */
function ArchivesTab( { archiveSettings, publishedAuthorCount, onSaved } ) {
	const [ authorIndex, setAuthorIndex ] = useState(
		archiveSettings.author_archive?.index ?? null
	);
	const [ dateIndex, setDateIndex ] = useState(
		archiveSettings.date_archive?.index !== false
	);
	const [ searchIndex, setSearchIndex ] = useState(
		archiveSettings.search?.index !== false
	);
	const [ status, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const recommendationText =
		1 === publishedAuthorCount
			? __(
					'Recommendation right now: Noindex (this site has a single published author).',
					'abds-seo'
			  )
			: __(
					'Recommendation right now: Index (this site has multiple published authors).',
					'abds-seo'
			  );

	const save = async () => {
		setNotice( null );
		try {
			const fresh = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/search-appearance/settings/archives',
					method: 'POST',
					data: {
						author_archive_index: authorIndex,
						date_archive_index: dateIndex,
						search_index: searchIndex,
					},
				} )
			);
			onSaved( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save these settings.', 'abds-seo' ),
			} );
		}
	};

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

				<SelectControl
					label={ __( 'Author Archive', 'abds-seo' ) }
					help={ recommendationText }
					value={ TRI_STATE_TO_SELECT( authorIndex ) }
					options={ [
						{
							label: __( 'Follow recommendation', 'abds-seo' ),
							value: '',
						},
						{ label: __( 'Index', 'abds-seo' ), value: '1' },
						{ label: __( 'Noindex', 'abds-seo' ), value: '0' },
					] }
					onChange={ ( value ) =>
						setAuthorIndex( SELECT_TO_TRI_STATE( value ) )
					}
				/>

				<SelectControl
					label={ __( 'Date Archive', 'abds-seo' ) }
					value={ dateIndex ? '1' : '0' }
					options={ [
						{ label: __( 'Index', 'abds-seo' ), value: '1' },
						{ label: __( 'Noindex', 'abds-seo' ), value: '0' },
					] }
					onChange={ ( value ) => setDateIndex( '1' === value ) }
				/>

				<SelectControl
					label={ __( 'Search Results', 'abds-seo' ) }
					value={ searchIndex ? '1' : '0' }
					options={ [
						{ label: __( 'Index', 'abds-seo' ), value: '1' },
						{ label: __( 'Noindex', 'abds-seo' ), value: '0' },
					] }
					onChange={ ( value ) => setSearchIndex( '1' === value ) }
				/>

				<p>
					<SaveButton
						status={ status }
						onClick={ save }
						idleLabel={ __( 'Save changes', 'abds-seo' ) }
						savingLabel={ __( 'Saving…', 'abds-seo' ) }
						savedLabel={ __( 'Saved', 'abds-seo' ) }
					/>
				</p>
			</BentoCard>
		</div>
	);
}

/**
 * The System tab: the read-only 404 policy (never user-configurable — see
 * ABDS_SEO_Policy_Engine::type_settings_for_key()) and the attachment→parent
 * redirect toggle. Saves via the same /settings/archives route as
 * ArchivesTab, sending only attachment_redirect.
 *
 * @param {Object}   props                 Props.
 * @param {Object}   props.archiveSettings snapshot.archive_settings.
 * @param {Function} props.onSaved         Called with the fresh full snapshot after a successful save.
 * @return {JSX.Element} The tab.
 */
function SystemTab( { archiveSettings, onSaved } ) {
	const [ attachmentRedirect, setAttachmentRedirect ] = useState(
		Boolean( archiveSettings.attachment_redirect )
	);
	const [ status, runSave ] = useSaveStatus();
	const [ notice, setNotice ] = useState( null );

	const save = async () => {
		setNotice( null );
		try {
			const fresh = await runSave( () =>
				apiFetch( {
					path: '/abds-seo/v1/search-appearance/settings/archives',
					method: 'POST',
					data: { attachment_redirect: attachmentRedirect },
				} )
			);
			onSaved( fresh );
		} catch ( err ) {
			setNotice( {
				status: 'error',
				text:
					err?.message ||
					__( 'Could not save these settings.', 'abds-seo' ),
			} );
		}
	};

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

				<p>
					<strong>{ __( '404 pages', 'abds-seo' ) }</strong>
					{ ' — ' }
					{ __( 'Always Noindex. Not configurable.', 'abds-seo' ) }
				</p>

				<CheckboxControl
					label={ __(
						'Redirect attachment pages to their parent post',
						'abds-seo'
					) }
					checked={ attachmentRedirect }
					onChange={ setAttachmentRedirect }
				/>

				<p>
					<SaveButton
						status={ status }
						onClick={ save }
						idleLabel={ __( 'Save changes', 'abds-seo' ) }
						savingLabel={ __( 'Saving…', 'abds-seo' ) }
						savedLabel={ __( 'Saved', 'abds-seo' ) }
					/>
				</p>
			</BentoCard>
		</div>
	);
}

/**
 * The screen shell: fetches the full settings snapshot once, renders a
 * TabPanel whose tab list is restricted to abdsSeoSearchAppearance.tabs.
 *
 * @return {JSX.Element} The screen.
 */
function SearchAppearanceScreen() {
	const [ snapshot, setSnapshot ] = useState( null );
	const [ loadError, setLoadError ] = useState( null );

	const load = useCallback( () => {
		apiFetch( { path: '/abds-seo/v1/search-appearance/settings' } )
			.then( setSnapshot )
			.catch( () =>
				setLoadError(
					__(
						'Could not load Search Appearance settings.',
						'abds-seo'
					)
				)
			);
	}, [] );

	useEffect( () => {
		load();
	}, [ load ] );

	if ( loadError ) {
		return (
			<Notice status="error" isDismissible={ false }>
				{ loadError }
			</Notice>
		);
	}

	if ( ! snapshot ) {
		return <Spinner />;
	}

	const readyTabs = window.abdsSeoSearchAppearance?.tabs || [];

	const allTabs = [
		{
			name: 'global',
			title: __( 'Global', 'abds-seo' ),
			render: () => (
				<GlobalTab
					settings={ snapshot.global }
					defaults={ snapshot.schema_defaults }
					onSaved={ setSnapshot }
				/>
			),
		},
		{
			name: 'content_types',
			title: __( 'Content Types', 'abds-seo' ),
			render: () => (
				<ContentTypesTab
					snapshot={ snapshot }
					onSaved={ setSnapshot }
				/>
			),
		},
		{
			name: 'taxonomies',
			title: __( 'Taxonomies', 'abds-seo' ),
			render: () => (
				<TaxonomiesTab snapshot={ snapshot } onSaved={ setSnapshot } />
			),
		},
		{
			name: 'archives',
			title: __( 'Archives', 'abds-seo' ),
			render: () => (
				<ArchivesTab
					archiveSettings={ snapshot.archive_settings }
					publishedAuthorCount={ snapshot.published_author_count }
					onSaved={ setSnapshot }
				/>
			),
		},
		{
			name: 'system',
			title: __( 'System', 'abds-seo' ),
			render: () => (
				<SystemTab
					archiveSettings={ snapshot.archive_settings }
					onSaved={ setSnapshot }
				/>
			),
		},
	];

	const tabs = allTabs.filter( ( tab ) => readyTabs.includes( tab.name ) );

	if ( 0 === tabs.length ) {
		return null;
	}

	return <TabPanel tabs={ tabs }>{ ( tab ) => tab.render() }</TabPanel>;
}

const root = document.getElementById( 'abds-seo-search-appearance-root' );
if ( root ) {
	createRoot( root ).render( <SearchAppearanceScreen /> );
}
