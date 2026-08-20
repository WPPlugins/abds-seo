<?php
/**
 * Makes the SEO score/recommendations visible outside the Gutenberg sidebar.
 *
 * The plugin's only per-post UI was the Gutenberg sidebar panel — on a
 * Classic Editor screen (with or without a third-party page builder) there
 * is no integration point at all, so the plugin looks completely broken
 * beyond the admin menu. Confirmed on a live client site (neborak.com.ua,
 * Classic Editor + iDance Site Builder), 17Aug26.
 *
 * Reuses the existing scan data end to end — ABDS_SEO_Content_Analyzer is
 * the same analyzer the Gutenberg sidebar and the background score-cache job
 * already use, and wp_abds_seo_page_scores is the same table
 * ABDS_SEO_Reports already reads. This class adds two more render points for
 * that same data, not a second analysis path:
 *
 *   1. A classic meta box, shown only when the current post/post-type screen
 *      is NOT using the block editor.
 *   2. An SEO-score column in the post list, editor-independent (also
 *      benefits Gutenberg users — the report that surfaced this gap called
 *      it "the main proof the plugin is working" for a site owner glancing
 *      at their post list).
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Classic-editor meta box + post-list score column.
 */
class ABDS_SEO_Score_Visibility {

	/**
	 * List-table column id.
	 */
	const COLUMN_ID = 'abds_seo_score';

	/**
	 * In-request cache of post_id => score (null = not yet analyzed),
	 * populated in bulk by prime_score_cache() to avoid one query per list-
	 * table row.
	 *
	 * @var array<int,?int>
	 */
	protected array $score_cache = array();

	/**
	 * Registers this class's hooks with the plugin's hook loader.
	 *
	 * @param ABDS_SEO_Loader $loader Hook loader.
	 */
	public function register_hooks( ABDS_SEO_Loader $loader ): void {
		$loader->add_action( 'add_meta_boxes', $this, 'maybe_add_classic_meta_box', 10, 2 );
		// Priority 5, ahead of ABDS_SEO_Content_Score_Cache's save_post hook
		// (default priority 10): the keyword has to be written to post meta
		// BEFORE that hook re-runs analyze(), or the score it caches would
		// be one save behind whatever was just typed.
		$loader->add_action( 'save_post', $this, 'save_classic_meta_box', 5, 1 );
		$loader->add_action( 'admin_enqueue_scripts', $this, 'enqueue_classic_meta_box_assets' );
		$loader->add_filter( 'the_posts', $this, 'prime_score_cache', 10, 1 );
		// Column hooks are per-post-type dynamic hook names, so they're
		// registered from an init callback (after custom post types exist),
		// the same pattern ABDS_SEO_Core::register_meta_fields() uses.
		$loader->add_action( 'init', $this, 'register_column_hooks' );
	}

	/**
	 * Registers the post-list score column for every public post type.
	 */
	public function register_column_hooks(): void {
		foreach ( get_post_types( array( 'public' => true ) ) as $post_type ) {
			add_filter( "manage_{$post_type}_posts_columns", array( $this, 'add_score_column' ) );
			add_action( "manage_{$post_type}_posts_custom_column", array( $this, 'render_score_column' ), 10, 2 );
		}
	}

	/**
	 * Adds the classic-editor fallback meta box, but only when this screen
	 * genuinely isn't using the block editor — on a Gutenberg screen the
	 * sidebar panel already covers this, and showing both would just be
	 * confusing duplication.
	 *
	 * @param string  $post_type Post type of the current screen.
	 * @param WP_Post $post      Post being edited.
	 */
	public function maybe_add_classic_meta_box( string $post_type, $post ): void {
		if ( ! ( $post instanceof WP_Post ) || ! in_array( $post_type, get_post_types( array( 'public' => true ) ), true ) ) {
			return;
		}

		if ( ! current_user_can( ABDS_SEO_Activator::CONTENT_CAPABILITY ) || ! current_user_can( 'edit_post', $post->ID ) ) {
			return;
		}

		if ( use_block_editor_for_post( $post ) ) {
			return;
		}

		add_meta_box(
			'abds-seo-classic-score',
			__( 'ABDS SEO', 'abds-seo' ),
			array( $this, 'render_classic_meta_box' ),
			$post_type,
			'side',
			'high'
		);
	}

	/**
	 * Renders the classic-editor fallback meta box: the SEO title / meta
	 * description fields with the same 60/160-char gauges and pixel-accurate
	 * Google snippet preview the Gutenberg sidebar has (src/sidebar.js,
	 * src/snippet-width.js — see enqueue_classic_meta_box_assets(), which
	 * loads a vanilla-JS port of the exact same truncation algorithm and
	 * constants so both surfaces agree pixel-for-pixel), then the same score
	 * and recommendations the sidebar shows, via the same analyzer call the
	 * sidebar's REST endpoint uses.
	 *
	 * @param WP_Post $post Post being edited.
	 */
	public function render_classic_meta_box( WP_Post $post ): void {
		$keyword   = (string) get_post_meta( $post->ID, '_abds_seo_focus_keyword', true );
		$seo_title = (string) get_post_meta( $post->ID, '_abds_seo_title', true );
		$seo_desc  = (string) get_post_meta( $post->ID, '_abds_seo_description', true );
		$permalink = (string) get_permalink( $post->ID );

		wp_nonce_field( 'abds_seo_classic_meta_' . $post->ID, 'abds_seo_classic_meta_nonce' );

		echo '<div class="abds-seo-classic-snippet" data-abds-seo-snippet>';

		printf(
			'<p class="abds-seo-classic-field"><label for="abds-seo-classic-title"><strong>%1$s</strong></label> <span class="abds-seo-char-count" data-abds-seo-count data-max="60"></span><br><input type="text" id="abds-seo-classic-title" name="abds_seo_classic_title" class="widefat" data-abds-seo-field="title" value="%2$s" placeholder="%3$s"></p>',
			esc_html__( 'SEO title', 'abds-seo' ),
			esc_attr( $seo_title ),
			esc_attr( $post->post_title )
		);

		printf(
			'<p class="abds-seo-classic-field"><label for="abds-seo-classic-description"><strong>%1$s</strong></label> <span class="abds-seo-char-count" data-abds-seo-count data-max="160"></span><br><textarea id="abds-seo-classic-description" name="abds_seo_classic_description" class="widefat" rows="3" data-abds-seo-field="description">%2$s</textarea></p>',
			esc_html__( 'Meta description', 'abds-seo' ),
			esc_textarea( $seo_desc )
		);

		printf(
			'<div class="abds-seo-snippet-preview" data-abds-seo-preview><div class="abds-seo-snippet-title" data-abds-seo-preview-title></div><div class="abds-seo-snippet-url">%1$s</div><div class="abds-seo-snippet-description" data-abds-seo-preview-description></div></div><noscript><p>%2$s</p></noscript>',
			esc_html( $permalink ),
			esc_html__( 'Enable JavaScript to see the live search-result preview.', 'abds-seo' )
		);

		echo '</div>';

		printf(
			'<p><label for="abds-seo-classic-focus-keyword"><strong>%1$s</strong></label><br><input type="text" id="abds-seo-classic-focus-keyword" name="abds_seo_classic_focus_keyword" class="widefat" value="%2$s"></p>',
			esc_html__( 'Focus keyword', 'abds-seo' ),
			esc_attr( $keyword )
		);

		if ( '' === $keyword ) {
			printf(
				'<p>%s</p>',
				esc_html__( 'Set a focus keyword and save/update this post to get an SEO score and recommendations.', 'abds-seo' )
			);
			$this->print_dashboard_link();
			return;
		}

		$result = ( new ABDS_SEO_Content_Analyzer() )->analyze( $post->ID, $keyword );
		$status = ABDS_SEO_Content_Analyzer::categorize_score( $result['content_score'] );

		printf(
			'<p><strong>%1$s</strong> <span class="abds-seo-score abds-seo-score--%2$s">%3$d/100</span></p>',
			esc_html__( 'SEO score:', 'abds-seo' ),
			esc_attr( $status ),
			(int) $result['content_score']
		);

		if ( empty( $result['recommendations'] ) ) {
			printf( '<p>%s</p>', esc_html__( 'No issues found for this focus keyword.', 'abds-seo' ) );
		} else {
			echo '<ul class="abds-seo-classic-recommendations">';
			foreach ( $result['recommendations'] as $recommendation ) {
				printf( '<li>%s</li>', esc_html( (string) $recommendation['message'] ) );
			}
			echo '</ul>';
		}

		printf(
			'<p><a href="%s">%s</a></p>',
			esc_url( get_edit_post_link( $post->ID, 'raw' ) ),
			esc_html__( 'Re-run analysis (reloads this page)', 'abds-seo' )
		);
		$this->print_dashboard_link();
	}

	/**
	 * Persists the classic meta box's fields. Writes through
	 * update_post_meta() to the exact same meta keys and sanitizers the
	 * Gutenberg REST path already uses (ABDS_SEO_Core::register_meta_fields()),
	 * so a value saved here is indistinguishable from one saved via the
	 * block editor — the existing changes-log and score-cache save_post
	 * hooks that already watch these meta keys keep working unchanged. Each
	 * field is saved independently (isset() per field, not one all-or-
	 * nothing check) so a request missing one field for any reason doesn't
	 * wipe the others.
	 *
	 * @param int $post_id Post being saved.
	 */
	public function save_classic_meta_box( int $post_id ): void {
		if ( ! isset( $_POST['abds_seo_classic_meta_nonce'] ) ||
			! wp_verify_nonce( sanitize_text_field( wp_unslash( $_POST['abds_seo_classic_meta_nonce'] ) ), 'abds_seo_classic_meta_' . $post_id )
		) {
			return;
		}

		if ( wp_is_post_autosave( $post_id ) || wp_is_post_revision( $post_id ) ) {
			return;
		}

		if ( ! current_user_can( ABDS_SEO_Activator::CONTENT_CAPABILITY ) || ! current_user_can( 'edit_post', $post_id ) ) {
			return;
		}

		if ( isset( $_POST['abds_seo_classic_focus_keyword'] ) ) {
			update_post_meta( $post_id, '_abds_seo_focus_keyword', sanitize_text_field( wp_unslash( $_POST['abds_seo_classic_focus_keyword'] ) ) );
		}

		if ( isset( $_POST['abds_seo_classic_title'] ) ) {
			update_post_meta( $post_id, '_abds_seo_title', sanitize_text_field( wp_unslash( $_POST['abds_seo_classic_title'] ) ) );
		}

		if ( isset( $_POST['abds_seo_classic_description'] ) ) {
			update_post_meta( $post_id, '_abds_seo_description', sanitize_textarea_field( wp_unslash( $_POST['abds_seo_classic_description'] ) ) );
		}
	}

	/**
	 * Enqueues the classic meta box's own vanilla-JS char-count gauges +
	 * snippet preview, and its CSS — scoped to the exact same "genuinely not
	 * using the block editor" check maybe_add_classic_meta_box() uses, so
	 * this never loads on a Gutenberg screen (where the meta box itself
	 * isn't even registered). Nothing else on post.php/post-new.php loads
	 * this plugin's assets today — ABDS_SEO_Admin::enqueue_assets() only
	 * fires on the plugin's own admin pages.
	 *
	 * @param string $hook_suffix Current admin page hook.
	 */
	public function enqueue_classic_meta_box_assets( string $hook_suffix ): void {
		if ( ! in_array( $hook_suffix, array( 'post.php', 'post-new.php' ), true ) ) {
			return;
		}

		global $post;
		if ( ! ( $post instanceof WP_Post ) || use_block_editor_for_post( $post ) ) {
			return;
		}

		wp_enqueue_script(
			'abds-seo-classic-meta-box',
			ABDS_SEO_PLUGIN_URL . 'admin/js/classic-meta-box.js',
			array(),
			ABDS_SEO_VERSION,
			true
		);

		wp_localize_script(
			'abds-seo-classic-meta-box',
			'abdsSeoClassicMeta',
			array(
				'noTitle'       => __( '(No title)', 'abds-seo' ),
				'noDescription' => __( '(No description)', 'abds-seo' ),
			)
		);

		wp_enqueue_style(
			'abds-seo-classic-meta-box',
			ABDS_SEO_PLUGIN_URL . 'admin/css/classic-meta-box.css',
			array(),
			ABDS_SEO_VERSION
		);
	}

	/**
	 * Prints the "open full Dashboard" link shared by both meta-box states.
	 */
	protected function print_dashboard_link(): void {
		printf(
			'<p><a href="%s">%s</a></p>',
			esc_url( admin_url( 'admin.php?page=' . ABDS_SEO_Admin::MENU_SLUG ) ),
			esc_html__( 'Open full SEO Dashboard', 'abds-seo' )
		);
	}

	/**
	 * Adds the SEO-score column to a post-list screen. Labeled "ABDS SEO",
	 * not just "SEO" — confirmed live (18Aug26) that a bare "SEO" label is
	 * genuinely ambiguous next to Yoast's and Rank Math's own same-named
	 * columns when more than one SEO plugin is active on a screen.
	 *
	 * @param array<string,string> $columns Existing columns.
	 * @return array<string,string>
	 */
	public function add_score_column( array $columns ): array {
		$columns[ self::COLUMN_ID ] = __( 'ABDS SEO', 'abds-seo' );
		return $columns;
	}

	/**
	 * Renders one row's SEO-score column cell.
	 *
	 * @param string $column  Column id being rendered.
	 * @param int    $post_id Post ID for this row.
	 */
	public function render_score_column( string $column, int $post_id ): void {
		if ( self::COLUMN_ID !== $column ) {
			return;
		}

		$score = $this->score_for( $post_id );

		if ( null === $score ) {
			echo '&#8212;';
			return;
		}

		$status = ABDS_SEO_Content_Analyzer::categorize_score( $score );
		printf( '<span class="abds-seo-score abds-seo-score--%1$s">%2$d</span>', esc_attr( $status ), (int) $score );
	}

	/**
	 * Bulk-primes the score cache for a set of posts (one query for the
	 * whole list-table page instead of one per row) — the same anti-N+1
	 * discipline ABDS_SEO_Reports::query() already applies.
	 *
	 * @param WP_Post[] $posts Posts from the query this filters.
	 * @return WP_Post[] Unmodified — this is a read-only side effect.
	 */
	public function prime_score_cache( array $posts ): array {
		if ( ! is_admin() || empty( $posts ) ) {
			return $posts;
		}

		global $wpdb;
		$post_ids = array_map( 'intval', wp_list_pluck( $posts, 'ID' ) );
		if ( empty( $post_ids ) ) {
			return $posts;
		}

		$table        = $wpdb->prefix . 'abds_seo_page_scores';
		$placeholders = implode( ', ', array_fill( 0, count( $post_ids ), '%d' ) );

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.PreparedSQLPlaceholders.ReplacementsWrongNumber, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare, WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, PluginCheck.Security.DirectDB.UnescapedDBParameter -- $table is $wpdb->prefix plus a hardcoded literal, never user input; every post id is passed through $wpdb->prepare(). Runs once per list-table page view (bulk prefetch), not per row.
		$rows = $wpdb->get_results(
			$wpdb->prepare( "SELECT post_id, content_score FROM {$table} WHERE post_id IN ({$placeholders})", $post_ids )
		);
		// phpcs:enable

		foreach ( $rows as $row ) {
			$this->score_cache[ (int) $row->post_id ] = null !== $row->content_score ? (int) round( (float) $row->content_score ) : null;
		}

		return $posts;
	}

	/**
	 * A post's cached score, falling back to a single-row query if
	 * prime_score_cache() didn't already cover it (e.g. a Quick Edit AJAX
	 * row refresh, which doesn't run through the main list-table query).
	 *
	 * @param int $post_id Post ID.
	 * @return ?int Content score 0-100, or null if never analyzed.
	 */
	protected function score_for( int $post_id ): ?int {
		if ( array_key_exists( $post_id, $this->score_cache ) ) {
			return $this->score_cache[ $post_id ];
		}

		global $wpdb;
		$table = $wpdb->prefix . 'abds_seo_page_scores';

		// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, PluginCheck.Security.DirectDB.UnescapedDBParameter -- $table is $wpdb->prefix plus a hardcoded literal, never user input; $post_id is passed through $wpdb->prepare(). Fallback path only, not the common case.
		$score = $wpdb->get_var( $wpdb->prepare( "SELECT content_score FROM {$table} WHERE post_id = %d", $post_id ) );
		// phpcs:enable

		$this->score_cache[ $post_id ] = null !== $score ? (int) round( (float) $score ) : null;

		return $this->score_cache[ $post_id ];
	}
}
