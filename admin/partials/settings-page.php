<?php
/**
 * Settings screen. Base settings are a plain no-JS form; below it a bento grid
 * of React cards, each mounting into its own root: the free licence card, and
 * (from the Pro add-on, when unlocked) AI/SERP/GSC/DataForSEO/digest/cabinet/CRO
 * — otherwise a locked upgrade teaser from the free bundle.
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Wrapped in an immediately-invoked closure so every variable below is a
 * genuine function-local, not a top-level "global" one — see the matching
 * comment in dashboard-page.php for why.
 */
( function () {
	$settings  = get_option( ABDS_SEO_Migration_Manager::SETTINGS_OPTION, array() );
	$keep_data = ! empty( $settings['keep_data_on_uninstall'] );
	?>
	<div class="wrap abds-seo-wrap">
		<h1><?php esc_html_e( 'ABDS SEO — Settings', 'abds-seo' ); ?></h1>

		<?php // Current-tier badge with a link to license management (React). ?>
		<div id="abds-seo-tier-indicator-root"></div>

		<?php // Tier comparison + prices + Buy link — every "Upgrade plan" CTA in the plugin lands here (React). ?>
		<div id="abds-seo-upgrade-root"></div>

		<?php // Full feature catalog (Stage 9.6, Block 3.3): what the Free tier already includes, alongside every Pro feature — not just a wall of upsells with no context for what's already unlocked (React). ?>
		<div id="abds-seo-feature-catalog-root"></div>

		<?php if ( isset( $_GET['abds-seo-saved'] ) ) : // phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only flash flag, not used for any state change. ?>
			<div class="notice notice-success is-dismissible">
				<p><?php esc_html_e( 'Settings saved.', 'abds-seo' ); ?></p>
			</div>
		<?php endif; ?>

		<form method="post" action="<?php echo esc_url( admin_url( 'admin-post.php' ) ); ?>">
			<?php wp_nonce_field( 'abds_seo_save_settings' ); ?>
			<input type="hidden" name="action" value="abds_seo_save_settings" />

			<table class="form-table" role="presentation">
				<tr>
					<th scope="row"><?php esc_html_e( 'Data on plugin deletion', 'abds-seo' ); ?></th>
					<td>
						<label>
							<input type="checkbox" name="keep_data_on_uninstall" value="1" <?php checked( $keep_data ); ?> />
							<?php esc_html_e( "Keep the plugin's tables and settings after deletion", 'abds-seo' ); ?>
						</label>
					</td>
				</tr>
			</table>

			<?php submit_button( __( 'Save changes', 'abds-seo' ) ); ?>
		</form>

		<hr />

		<?php
		// The premium settings are React cards in a bento grid, each mounting
		// into its own root: the free licence card here, and — via the Pro
		// add-on, when the feature is unlocked — AI/SERP/GSC/DataForSEO/digest/
		// cabinet/CRO. While a feature is locked, the free bundle fills its card
		// with an upgrade teaser instead. The wrapper divs are display:contents
		// (see .abds-seo-settings-mount) so each card sits directly in the grid.
		?>
		<div class="abds-seo-bento abds-seo-bento--settings">
			<div id="abds-seo-license-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-ai-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-serp-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-gsc-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-dataforseo-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-digest-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-cabinet-root" class="abds-seo-settings-mount"></div>
			<div id="abds-seo-cro-settings-root" class="abds-seo-settings-mount"></div>
		</div>
		<noscript>
			<p class="description">
				<?php esc_html_e( 'These settings require JavaScript. Without an AI key, the rule-based content analysis keeps working.', 'abds-seo' ); ?>
			</p>
		</noscript>
	</div>
	<?php
} )();
