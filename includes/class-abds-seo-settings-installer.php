<?php
/**
 * Versioned, additive backfill of the abds_seo_settings option's shape —
 * the settings-array analogue of ABDS_SEO_Activator's
 * CAPS_VERSION_OPTION/CAPS_VERSION/maybe_upgrade_caps() pattern.
 *
 * WordPress's add_option() (used by ABDS_SEO_Activator::set_default_options()
 * on activation) is a no-op on a site that already has the option — so a new
 * top-level key introduced by a later release would simply never appear
 * for an existing install without an explicit, version-gated backfill like
 * this one. Runs on plugins_loaded, safe on every request (early-returns
 * once the stored version matches).
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Backfills new abds_seo_settings keys onto existing installs.
 */
class ABDS_SEO_Settings_Installer {

	/**
	 * Option name the applied settings-shape version is stored under.
	 */
	const SETTINGS_VERSION_OPTION = 'abds_seo_settings_version';

	/**
	 * Current settings-shape revision. '1' (implicit, never stored) is the
	 * shape ABDS_SEO_Activator::set_default_options() has always created:
	 * migration_completed, ai_provider, ai_api_key_encrypted,
	 * keep_data_on_uninstall. '2' is R2's addition of the five
	 * Search-Appearance-related top-level keys below.
	 */
	const SETTINGS_VERSION = '2';

	/**
	 * Re-runs the additive backfill once per SETTINGS_VERSION bump.
	 */
	public static function maybe_upgrade(): void {
		if ( get_option( self::SETTINGS_VERSION_OPTION ) === self::SETTINGS_VERSION ) {
			return;
		}

		self::backfill_v2();

		update_option( self::SETTINGS_VERSION_OPTION, self::SETTINGS_VERSION );
	}

	/**
	 * Adds the R2 top-level settings keys when they don't already exist —
	 * additive only, never overwrites a value already present (an install
	 * that already has any of these from an internal beta build keeps its
	 * values). Also flushes rewrite rules once: F2.6's sitemap rewrite rule
	 * only takes effect after a flush, which new installs get for free from
	 * ABDS_SEO_Activator::activate() but an existing site upgrading in
	 * place never re-runs.
	 */
	protected static function backfill_v2(): void {
		$settings = get_option( 'abds_seo_settings', array() );

		update_option( 'abds_seo_settings', self::merge_v2_defaults( $settings ) );

		flush_rewrite_rules();
	}

	/**
	 * The pure half of backfill_v2(): given whatever's currently stored,
	 * returns it with the R2 top-level keys added wherever missing. No WP
	 * calls, unit-tested directly.
	 *
	 * @param array $settings Current abds_seo_settings value (may be missing
	 *                         any or all of the R2 keys, or be empty).
	 * @return array The settings array with every R2 default key present.
	 */
	public static function merge_v2_defaults( array $settings ): array {
		$defaults = array(
			'global'            => array(
				'title_separator'      => '-',
				'title_template'       => '{{title}} {{sep}} {{site_name}}',
				'description_template' => '',
				'default_robots'       => 'index,follow',
				'default_og_image'     => '',
			),
			'type_settings'     => array(),
			'taxonomy_settings' => array(),
			'archive_settings'  => array(
				'author_archive'      => array( 'index' => null ),
				'date_archive'        => array( 'index' => false ),
				'search'              => array( 'index' => false ),
				'attachment_redirect' => false,
			),
			'sitemap'           => array(
				'include_images' => false,
			),
		);

		foreach ( $defaults as $key => $value ) {
			if ( ! array_key_exists( $key, $settings ) ) {
				$settings[ $key ] = $value;
			}
		}

		return $settings;
	}
}
