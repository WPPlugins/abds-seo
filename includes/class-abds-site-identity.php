<?php
/**
 * Cross-product per-site identifier: one WordPress installation gets exactly
 * ONE hash, no matter how many ABDS plugins run on it (abds-seo, abds-seo-pro,
 * abds-connect, abds-connect-pro all read/write the SAME option) or which one
 * happens to load first. Whichever plugin's code runs get_hash() first on this
 * site creates the value; every other plugin — this one on the next request,
 * or a different product's plugin in the same request — just reads it back.
 *
 * This exists because each ABDS_License_Client-based plugin used to mint its
 * OWN random instance hash independently, so a site running both a free
 * plugin and its Pro add-on consumed TWO activation slots on the license
 * server for ONE physical site — a max_sites=1 licence could never unlock
 * the paid tier at all (found verifying the ABDS SEO Pro 0.9.1 release,
 * 01Sep26). See ABDS_SEO_License_Store::instance_hash() and
 * ABDS_License_Client::instance_hash() for the two call sites this replaces.
 *
 * Deliberately NOT derived from the site's URL (home_url()/site_url()): a
 * domain change, an http->https migration, or a stand->prod promotion must
 * never look like a new site to the license server and silently burn another
 * activation slot. The hash is pure random identity, generated once.
 *
 * Deliberately NEVER deleted by any plugin's own uninstall routine, even
 * under an explicit "delete all my data" choice — this option is not that
 * plugin's own data; it is shared site identity another ABDS plugin
 * currently installed (or installed later) may still depend on. Deleting it
 * would force a fresh hash next time something needs one, silently orphaning
 * whatever activation slot the old hash held on the license server.
 *
 * This exact file is intentionally duplicated verbatim into every ABDS
 * plugin that activates a license (abds-seo, abds-seo-pro, abds-connect-pro,
 * and abds-connect if it ever grows its own activation flow) — the same
 * physical-duplication pattern this codebase already uses for
 * ABDS_License_Client itself. Keep every copy identical.
 *
 * @package ABDS
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// This exact file is loaded by more than one ABDS plugin on the same
// request (e.g. the free plugin's own require alongside this add-on's) --
// each is a SEPARATE file on disk, so require_once's own dedup (by path)
// does not stop a second copy from re-declaring the class. Guarded the same
// way ABDS_License_Client's file already is, for the same reason.
if ( ! class_exists( 'ABDS_Site_Identity' ) ) :

	// phpcs:disable WordPress.NamingConventions.PrefixAllGlobals.NonPrefixedClassFound -- deliberately ABDS_, not ABDS_SEO_: shared across every ABDS product, matching ABDS_License_Client's own naming for the same reason.
	/**
	 * Cross-product per-site identity.
	 */
	class ABDS_Site_Identity {
		// phpcs:enable

		/**
		 * Shared option name — deliberately NOT prefixed by product
		 * (abds_seo_*, abds_seo_pro_*, abds_connect_*): this identifies the
		 * WordPress installation itself, not any one plugin's private view
		 * of it.
		 */
		const OPTION = 'abds_site_instance_hash';

		/**
		 * This site's identifier — creates it once if no ABDS plugin has
		 * ever needed one on this site yet, otherwise returns the existing
		 * value.
		 *
		 * @return string
		 */
		public static function get_hash(): string {
			$hash = (string) get_option( self::OPTION, '' );

			if ( '' !== $hash ) {
				return $hash;
			}

			$hash = hash( 'sha256', wp_generate_password( 64, false ) . microtime() . wp_rand( 0, PHP_INT_MAX ) );
			update_option( self::OPTION, $hash, false );

			return $hash;
		}
	}

endif;
