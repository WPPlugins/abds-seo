<?php
/**
 * REST routes for the R2 Indexing screen — Sitemap + Robots.txt tabs,
 * namespace abds-seo/v1. Same D1 permission choice as the Search
 * Appearance controller — can_manage_plugin(), not the newer
 * SETTINGS_CAPABILITY — see that class's own docblock for the full
 * standing tech-debt note; it applies here identically. The robots.txt
 * route is GET-only (no PUT/POST) — free tier is view-only at the API
 * level, not merely hidden in the UI (F2.7).
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Registers and handles the Indexing REST routes.
 */
class ABDS_SEO_Indexing_Rest_Controller extends ABDS_SEO_REST_Base {

	/**
	 * Registers this class's action hooks with the plugin's hook loader.
	 *
	 * @param ABDS_SEO_Loader $loader Hook loader.
	 */
	public function register_hooks( ABDS_SEO_Loader $loader ): void {
		$loader->add_action( 'rest_api_init', $this, 'register_routes' );
	}

	/**
	 * Registers every REST route this controller owns.
	 */
	public function register_routes(): void {
		register_rest_route(
			self::NAMESPACE_V1,
			'/sitemap/status',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( $this, 'get_sitemap_status' ),
				'permission_callback' => array( $this, 'can_manage_plugin' ),
			)
		);

		register_rest_route(
			self::NAMESPACE_V1,
			'/sitemap/regenerate',
			array(
				'methods'             => WP_REST_Server::EDITABLE,
				'callback'            => array( $this, 'regenerate_sitemap' ),
				'permission_callback' => array( $this, 'can_manage_plugin' ),
			)
		);

		register_rest_route(
			self::NAMESPACE_V1,
			'/robots-txt',
			array(
				'methods'             => WP_REST_Server::READABLE,
				'callback'            => array( $this, 'get_robots_txt' ),
				'permission_callback' => array( $this, 'can_manage_plugin' ),
			)
		);
	}

	/**
	 * GET /sitemap/status.
	 *
	 * @return WP_REST_Response
	 */
	public function get_sitemap_status(): WP_REST_Response {
		return new WP_REST_Response( ( new ABDS_SEO_Sitemap_Controller() )->status() );
	}

	/**
	 * POST /sitemap/regenerate — forces a fresh build, returns the fresh
	 * status snapshot.
	 *
	 * @return WP_REST_Response
	 */
	public function regenerate_sitemap(): WP_REST_Response {
		$controller = new ABDS_SEO_Sitemap_Controller();
		$controller->regenerate();

		return new WP_REST_Response( $controller->status() );
	}

	/**
	 * GET /robots-txt — the live file's content plus this checker's three
	 * pure checks, and the same competitor flag the Sitemap tab shows (F2.7:
	 * the conflict warning appears on both tabs).
	 *
	 * @return WP_REST_Response
	 */
	public function get_robots_txt(): WP_REST_Response {
		$fetched     = ABDS_SEO_Robots_Txt_Checker::fetch();
		$sitemap_url = home_url( '/sitemap.xml' );

		return new WP_REST_Response(
			array(
				'content'               => $fetched['content'],
				'fetch_error'           => $fetched['fetch_error'],
				'sitemap_url'           => $sitemap_url,
				'has_active_competitor' => ( new ABDS_SEO_Compat_Detector() )->has_active_competitor(),
				'checks'                => array(
					'sitemap_declared'               => ABDS_SEO_Robots_Txt_Checker::sitemap_declared( $fetched['content'], $sitemap_url ),
					'wp_admin_blocked_appropriately' => ABDS_SEO_Robots_Txt_Checker::wp_admin_blocked_appropriately( $fetched['content'] ),
					'critical_disallow_all'          => ABDS_SEO_Robots_Txt_Checker::critical_disallow_all( $fetched['content'] ),
				),
			)
		);
	}
}
