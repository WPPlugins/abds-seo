<?php
/**
 * Dashboard: overall SEO score, scan history, prioritized page list — laid out
 * as a bento grid (Stage 7.6), with the overall score as the hero card and the
 * rest as smaller cards around it. A React screen mounts into
 * #abds-seo-dashboard-root when build/admin.js is present (see
 * ABDS_SEO_Admin::enqueue_assets()).
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Wrapped in an immediately-invoked closure so every variable below is a
 * genuine function-local, not a top-level "global" one — WordPress.NamingConventions.PrefixAllGlobals
 * otherwise treats top-level script variables in an included file the same
 * as real globals and demands an abds_seo_ prefix on template-local names
 * like $row or $settings, which would be misleading (they are private to
 * this render pass, never read from outside it).
 */
( function () {
	global $wpdb;

	$page_scores_table = $wpdb->prefix . 'abds_seo_page_scores';
	$scans_table       = $wpdb->prefix . 'abds_seo_scans';

	// phpcs:disable WordPress.DB.PreparedSQL.InterpolatedNotPrepared, WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching, PluginCheck.Security.DirectDB.UnescapedDBParameter -- $page_scores_table/$scans_table are built only from $wpdb->prefix plus a hardcoded literal, never user input, so string interpolation is safe here ($wpdb->prepare() cannot parameterize identifiers anyway). This dashboard is an admin-only screen loaded rarely (one pageview per visit), so the summary aggregates are recomputed on each load rather than cached — the query cost is negligible next to the page's own render cost.
	$avg_technical = $wpdb->get_var( "SELECT AVG(technical_score) FROM {$page_scores_table}" );
	$avg_content   = $wpdb->get_var( "SELECT AVG(content_score) FROM {$page_scores_table}" );
	$last_scan     = $wpdb->get_row( "SELECT * FROM {$scans_table} ORDER BY id DESC LIMIT 1" );

	// phpcs:enable

	// Ranked by ABDS_SEO_Priority_Service, not by raw score: a broken page
	// nobody visits matters less than a slightly-off page carrying real
	// traffic. Passing false forbids an inline GSC call — a cache miss
	// queues a background refresh instead of stalling this page load.
	// limit=0 (all) costs the same as any other limit — ranking trims the
	// already-fully-fetched candidate list, it doesn't re-query per limit —
	// so this reuses one call for both the "N issues across M pages"
	// summary and the top-10 table below.
	$attention            = ( new ABDS_SEO_Priority_Service() )->get_attention_list( 0, false );
	$abds_seo_issue_count = count( $attention['items'] );
	$abds_seo_table_items = array_slice( $attention['items'], 0, 10 );

	$abds_seo_license_status = ( new ABDS_SEO_License_Store() )->get_status();
	$abds_seo_license_state  = (string) ( $abds_seo_license_status['status'] ?? 'none' );
	$abds_seo_license_labels = array(
		'active'             => __( 'License active', 'abds-seo' ),
		'expired'            => __( 'License expired', 'abds-seo' ),
		'revoked'            => __( 'License revoked', 'abds-seo' ),
		'not_found'          => __( 'License not found', 'abds-seo' ),
		'site_limit_reached' => __( 'Site limit reached', 'abds-seo' ),
		'none'               => __( 'License not activated', 'abds-seo' ),
	);
	$abds_seo_license_label  = $abds_seo_license_labels[ $abds_seo_license_state ] ?? $abds_seo_license_labels['none'];
	$abds_seo_settings_url   = admin_url( 'admin.php?page=abds-seo-settings' );

	// Getting-started checklist (Yoast-pattern): four real, objectively
	// measurable milestones — no separate "completed" flag to maintain,
	// each step just reads data this plugin already has. Kept honest:
	// license activation is real progress toward full value, same as
	// Yoast's own checklist includes a Premium step, but it's one of
	// four, not a gate on the other three.
	// phpcs:disable WordPress.DB.DirectDatabaseQuery.DirectQuery, WordPress.DB.DirectDatabaseQuery.NoCaching -- same admin-only, once-per-pageview rationale as the avg_technical/avg_content queries above; $wpdb->postmeta is core, every value passed through prepare().
	$abds_seo_has_keyword       = (int) $wpdb->get_var(
		$wpdb->prepare( "SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE meta_key = %s AND meta_value != ''", '_abds_seo_focus_keyword' )
	) > 0;
	$abds_seo_has_title_or_desc = (int) $wpdb->get_var(
		$wpdb->prepare(
			"SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE meta_key IN (%s, %s) AND meta_value != ''",
			'_abds_seo_title',
			'_abds_seo_description'
		)
	) > 0;
	// phpcs:enable
	$abds_seo_checklist       = array(
		array(
			'done'  => (bool) $last_scan,
			'label' => __( 'Run your first site audit', 'abds-seo' ),
			'url'   => '#abds-seo-first-scan',
		),
		array(
			'done'  => $abds_seo_has_keyword,
			'label' => __( 'Set a focus keyword on at least one page', 'abds-seo' ),
			'url'   => admin_url( 'edit.php' ),
		),
		array(
			'done'  => $abds_seo_has_title_or_desc,
			'label' => __( 'Write an SEO title or meta description', 'abds-seo' ),
			'url'   => admin_url( 'edit.php' ),
		),
		array(
			'done'  => 'active' === $abds_seo_license_state,
			'label' => __( 'Activate your license to unlock Pro features', 'abds-seo' ),
			'url'   => $abds_seo_settings_url,
		),
	);
	$abds_seo_checklist_done  = count( array_filter( wp_list_pluck( $abds_seo_checklist, 'done' ) ) );
	$abds_seo_checklist_total = count( $abds_seo_checklist );

	// The "finishing onboarding" achievement moment (Task B/C wow layer,
	// ABDS-SEO-TZ-SCORE-WOW-093.md, owner-approved Mockup B as-is): the
	// checklist card normally disappears the moment it's done (see the
	// visibility condition below), which would mean nobody ever actually
	// SEES it finish. This renders it one last time, fully checked off,
	// with a one-time confetti burst — then flips a site option so it
	// never shows the completed state again. A real server-tracked flag
	// (not localStorage, unlike the per-post score-ring celebration in
	// sidebar.js/classic-meta-box.js) because this is a single site-wide
	// milestone, not something that varies per post or per browser.
	$abds_seo_onboarding_just_completed = false;
	if ( $abds_seo_checklist_done === $abds_seo_checklist_total && ! get_option( 'abds_seo_onboarding_celebrated' ) ) {
		$abds_seo_onboarding_just_completed = true;
		update_option( 'abds_seo_onboarding_celebrated', true );
	}

	// The overall score is the focus of the dashboard — the average of the
	// technical and content scores when both exist, otherwise whichever is
	// present. Its band drives the hero colour.
	$abds_seo_tech    = ( null !== $avg_technical ) ? (int) round( (float) $avg_technical ) : null;
	$abds_seo_content = ( null !== $avg_content ) ? (int) round( (float) $avg_content ) : null;
	if ( null !== $abds_seo_tech && null !== $abds_seo_content ) {
		$abds_seo_overall = (int) round( ( $abds_seo_tech + $abds_seo_content ) / 2 );
	} else {
		$abds_seo_overall = $abds_seo_tech ?? $abds_seo_content;
	}
	$abds_seo_band = 'na';
	if ( null !== $abds_seo_overall ) {
		$abds_seo_band = $abds_seo_overall >= 80 ? 'good' : ( $abds_seo_overall >= 50 ? 'ok' : 'poor' );
	}
	?>
	<div class="wrap abds-seo-wrap">
		<h1 class="abds-seo-page-title">
			<img
				class="abds-seo-logo"
				src="<?php echo esc_url( ABDS_SEO_PLUGIN_URL . 'assets/icon.svg' ); ?>"
				alt=""
				width="28"
				height="28"
			/>
			<?php esc_html_e( 'ABDS SEO — Dashboard', 'abds-seo' ); ?>
		</h1>

		<div class="abds-seo-bento">
			<?php // Hero: the overall SEO score is the largest, most prominent card. ?>
			<section class="abds-seo-bento-card abds-seo-bento-card--hero">
				<h2 class="abds-seo-bento-card__title"><?php esc_html_e( 'Overall SEO score', 'abds-seo' ); ?></h2>
				<p class="abds-seo-bento-card__desc">
					<?php esc_html_e( 'Average of the technical and content scores across analyzed pages.', 'abds-seo' ); ?>
				</p>
				<div class="abds-seo-hero-score abds-seo-hero-score--<?php echo esc_attr( $abds_seo_band ); ?>">
					<?php echo null !== $abds_seo_overall ? esc_html( (string) $abds_seo_overall ) : '—'; ?>
				</div>
				<div class="abds-seo-hero-substats">
					<div>
						<span class="abds-seo-hero-substats__num"><?php echo null !== $abds_seo_tech ? esc_html( (string) $abds_seo_tech ) : '—'; ?></span>
						<?php esc_html_e( 'Technical', 'abds-seo' ); ?>
					</div>
					<div>
						<span class="abds-seo-hero-substats__num"><?php echo null !== $abds_seo_content ? esc_html( (string) $abds_seo_content ) : '—'; ?></span>
						<?php esc_html_e( 'Content', 'abds-seo' ); ?>
					</div>
				</div>
			</section>

			<?php // Last scan. ?>
			<section class="abds-seo-bento-card abds-seo-bento-card--wide">
				<h2 class="abds-seo-bento-card__title"><?php esc_html_e( 'Last scan', 'abds-seo' ); ?></h2>
				<?php if ( isset( $_GET['abds-seo-scan-started'] ) ) : // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only post-redirect flash flag, not used for any state change. ?>
					<div class="notice notice-success inline">
						<p><?php esc_html_e( 'Audit started — scanning runs in the background and this card updates as pages finish.', 'abds-seo' ); ?></p>
					</div>
				<?php endif; ?>
				<?php if ( ! $last_scan ) : ?>
					<p class="abds-seo-bento-card__desc"><?php esc_html_e( "This site hasn't been audited yet — run the first scan to get a score and a prioritized list of what to fix.", 'abds-seo' ); ?></p>
					<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
						<?php wp_nonce_field( 'abds_seo_run_first_scan' ); ?>
						<input type="hidden" name="action" value="abds_seo_run_first_scan" />
						<?php submit_button( __( 'Run first site audit', 'abds-seo' ), 'primary', 'submit', false ); ?>
					</form>
				<?php elseif ( 'running' === $last_scan->status ) : ?>
					<p>
						<?php
						printf(
							/* translators: %d: number of pages scanned so far. */
							esc_html__( 'Scan in progress — %d pages scanned so far. This card will show the final count once it finishes.', 'abds-seo' ),
							(int) $last_scan->pages_scanned
						);
						?>
					</p>
				<?php else : ?>
					<p>
						<?php
						printf(
							/* translators: 1: scan status, 2: number of pages scanned. */
							esc_html__( 'Status: %1$s, pages: %2$d', 'abds-seo' ),
							esc_html( $last_scan->status ),
							(int) $last_scan->pages_scanned
						);
						?>
					</p>
					<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
						<?php wp_nonce_field( 'abds_seo_run_first_scan' ); ?>
						<input type="hidden" name="action" value="abds_seo_run_first_scan" />
						<?php submit_button( __( 'Run again', 'abds-seo' ), 'secondary', 'submit', false ); ?>
					</form>
				<?php endif; ?>
			</section>

			<?php // License status + the optional onboarding launcher (React). ?>
			<section class="abds-seo-bento-card abds-seo-bento-card--wide">
				<h2 class="abds-seo-bento-card__title"><?php esc_html_e( 'License and settings', 'abds-seo' ); ?></h2>
				<p class="abds-seo-license-status">
					<span class="dashicons dashicons-lock" aria-hidden="true"></span>
					<strong><?php echo esc_html( $abds_seo_license_label ); ?></strong>
					<?php if ( 'active' !== $abds_seo_license_state ) : ?>
						&mdash; <a href="<?php echo esc_url( $abds_seo_settings_url ); ?>"><?php esc_html_e( 'manage license', 'abds-seo' ); ?></a>
					<?php endif; ?>
				</p>
				<?php // Quick-setup wizard: a "run again" button + the modal, which auto-opens once. ?>
				<div id="abds-seo-onboarding-root" class="abds-seo-onboarding-launcher"></div>
			</section>

			<?php // Getting-started checklist (full width) — hidden once everything is done AND the completion moment has already been celebrated once, so a returning power user never sees a stale "getting started" card. ?>
			<?php if ( $abds_seo_checklist_done < $abds_seo_checklist_total || $abds_seo_onboarding_just_completed ) : ?>
				<section
					class="abds-seo-bento-card abds-seo-bento-card--full abds-seo-checklist"
					id="abds-seo-first-scan"
					<?php echo $abds_seo_onboarding_just_completed ? 'data-abds-seo-just-completed' : ''; ?>
				>
					<?php if ( $abds_seo_onboarding_just_completed ) : ?>
						<canvas class="abds-seo-checklist__confetti" data-abds-seo-confetti width="600" height="200" aria-hidden="true"></canvas>
					<?php endif; ?>
					<h2 class="abds-seo-bento-card__title">
						<?php
						printf(
							/* translators: 1: steps completed, 2: total steps. */
							esc_html__( 'Getting started (%1$d of %2$d)', 'abds-seo' ),
							(int) $abds_seo_checklist_done,
							(int) $abds_seo_checklist_total
						);
						?>
					</h2>
					<div class="abds-seo-checklist__bar" role="progressbar" aria-valuenow="<?php echo esc_attr( (string) $abds_seo_checklist_done ); ?>" aria-valuemin="0" aria-valuemax="<?php echo esc_attr( (string) $abds_seo_checklist_total ); ?>">
						<div class="abds-seo-checklist__bar-fill" style="--abds-seo-checklist-fill:<?php echo esc_attr( (string) ( $abds_seo_checklist_done / $abds_seo_checklist_total ) ); ?>"></div>
					</div>
					<ul class="abds-seo-checklist__list">
						<?php foreach ( $abds_seo_checklist as $abds_seo_step ) : ?>
							<li class="abds-seo-checklist__item<?php echo $abds_seo_step['done'] ? ' is-done' : ''; ?>">
								<span class="abds-seo-checklist__icon" aria-hidden="true"><?php echo $abds_seo_step['done'] ? '&#10003;' : ''; ?></span>
								<?php if ( $abds_seo_step['done'] ) : ?>
									<span><?php echo esc_html( $abds_seo_step['label'] ); ?></span>
								<?php else : ?>
									<a href="<?php echo esc_url( $abds_seo_step['url'] ); ?>"><?php echo esc_html( $abds_seo_step['label'] ); ?></a>
								<?php endif; ?>
							</li>
						<?php endforeach; ?>
					</ul>
				</section>
			<?php endif; ?>

			<?php // Prioritized attention list (full width). ?>
			<section class="abds-seo-bento-card abds-seo-bento-card--full">
				<h2 class="abds-seo-bento-card__title"><?php esc_html_e( 'Pages that need attention', 'abds-seo' ); ?></h2>
				<?php if ( $last_scan && $abds_seo_issue_count > 0 ) : ?>
					<p class="abds-seo-bento-card__desc">
						<strong>
							<?php
							printf(
								/* translators: 1: number of pages with issues, 2: total pages scanned. */
								esc_html__( '%1$d pages need attention out of %2$d scanned.', 'abds-seo' ),
								(int) $abds_seo_issue_count,
								(int) $last_scan->pages_scanned
							);
							?>
						</strong>
					</p>
				<?php endif; ?>
				<p class="abds-seo-bento-card__desc">
					<?php
					if ( $attention['traffic_available'] ) {
						printf(
							/* translators: %d: number of days in the traffic window. */
							esc_html__( 'Sorted by priority: issue severity weighted by real Search Console traffic over %d days.', 'abds-seo' ),
							(int) $attention['window_days']
						);
					} else {
						esc_html_e( 'Sorted by issue severity. Connect Search Console to weight priority by real page traffic.', 'abds-seo' );
					}
					?>
				</p>
				<table class="widefat striped">
					<thead>
						<tr>
							<th><?php esc_html_e( 'Page', 'abds-seo' ); ?></th>
							<th><?php esc_html_e( 'Priority', 'abds-seo' ); ?></th>
							<th><?php esc_html_e( 'Reasons', 'abds-seo' ); ?></th>
							<th><?php esc_html_e( 'Clicks', 'abds-seo' ); ?></th>
							<th><?php esc_html_e( 'Content score', 'abds-seo' ); ?></th>
						</tr>
					</thead>
					<tbody>
						<?php if ( empty( $abds_seo_table_items ) ) : ?>
							<tr>
								<td colspan="5"><?php esc_html_e( 'No problem pages found — or no scan has run yet.', 'abds-seo' ); ?></td>
							</tr>
						<?php else : ?>
							<?php
							foreach ( $abds_seo_table_items as $row ) :
								$page_title = '' !== $row['title'] ? $row['title'] : '#' . (int) $row['post_id'];
								?>
								<tr>
									<td>
										<a href="<?php echo esc_url( (string) $row['edit_link'] ); ?>">
											<?php echo esc_html( $page_title ); ?>
										</a>
									</td>
									<td><?php echo esc_html( (string) $row['score'] ); ?></td>
									<td><?php echo esc_html( implode( '; ', $row['reason_labels'] ) ); ?></td>
									<td><?php echo null !== $row['traffic'] ? esc_html( number_format_i18n( (int) $row['traffic'] ) ) : '—'; ?></td>
									<td><?php echo null !== $row['content_score'] ? esc_html( (string) $row['content_score'] ) : '—'; ?></td>
								</tr>
							<?php endforeach; ?>
						<?php endif; ?>
					</tbody>
				</table>
			</section>

			<?php // Premium overview: tier + a teaser for every locked feature (React, full width). ?>
			<section class="abds-seo-bento-card abds-seo-bento-card--full">
				<div id="abds-seo-premium-root"></div>
			</section>
		</div>

		<div id="abds-seo-dashboard-root"></div>
	</div>
	<?php
} )();
