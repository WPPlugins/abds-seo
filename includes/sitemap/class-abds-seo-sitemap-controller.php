<?php
/**
 * R2 (F2.6): WP glue for the plugin's own /sitemap.xml — rewrite rule,
 * cached serving, cache invalidation, and disabling WordPress core's own
 * /wp-sitemap.xml so the site never has two competing sitemaps. Zero
 * interaction with the wp_sitemaps_* provider system: this is a fully
 * separate, self-built sitemap, the same pattern
 * ABDS_SEO_Frontend_Output::dequeue_core_head_tags() already uses for
 * canonical (silence core's own version rather than filter it).
 *
 * Fully suppressed when a competitor SEO plugin is active — its own
 * sitemap (if any) takes over, matching every other frontend-output
 * suppression in this plugin.
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Serves /sitemap.xml and keeps it cached + invalidated.
 */
class ABDS_SEO_Sitemap_Controller {

	const TRANSIENT_KEY         = 'abds_seo_sitemap_xml';
	const TRANSIENT_TTL         = 12 * HOUR_IN_SECONDS;
	const LAST_GENERATED_OPTION = 'abds_seo_sitemap_last_generated';

	/**
	 * Competitor detector; consulted on every hook invocation, same as
	 * ABDS_SEO_Frontend_Output.
	 *
	 * @var ABDS_SEO_Compat_Detector
	 */
	protected ABDS_SEO_Compat_Detector $compat;

	/**
	 * Constructor.
	 *
	 * @param ABDS_SEO_Compat_Detector|null $compat Optional detector override.
	 */
	public function __construct( ?ABDS_SEO_Compat_Detector $compat = null ) {
		$this->compat = $compat ?? new ABDS_SEO_Compat_Detector();
	}

	/**
	 * Registers this class's hooks with the plugin's hook loader.
	 *
	 * @param ABDS_SEO_Loader $loader Hook loader.
	 */
	public function register_hooks( ABDS_SEO_Loader $loader ): void {
		$loader->add_action( 'init', $this, 'add_rewrite_rule' );
		$loader->add_filter( 'query_vars', $this, 'add_query_var' );
		// Priority 5: WordPress core's own redirect_canonical() also runs on
		// template_redirect at the default priority (10) and, for a rewrite
		// endpoint core doesn't itself recognize, adds a trailing slash and
		// 301s before this handler would ever run — same class of bug as
		// ABDS_SEO_Frontend_Output::maybe_redirect_attachment(), caught live
		// here the same way (curl -i showing the unwanted 301).
		$loader->add_action( 'template_redirect', $this, 'maybe_serve_sitemap', 5 );
		$loader->add_filter( 'wp_sitemaps_enabled', $this, 'maybe_disable_core_sitemap' );
		$loader->add_filter( 'robots_txt', $this, 'add_sitemap_line', 10, 1 );

		foreach ( array( 'save_post', 'deleted_post', 'trashed_post', 'saved_term', 'deleted_term' ) as $hook ) {
			$loader->add_action( $hook, $this, 'invalidate_cache' );
		}
		$loader->add_action( 'update_option_abds_seo_settings', $this, 'invalidate_cache' );
	}

	/**
	 * Registers the /sitemap.xml rewrite rule. Existing sites need a
	 * rewrite-rules flush to pick this up — ABDS_SEO_Settings_Installer's
	 * R2 backfill already does this once (see that class's own docblock);
	 * new installs get it free from ABDS_SEO_Activator::activate().
	 */
	public function add_rewrite_rule(): void {
		add_rewrite_rule( '^sitemap\.xml$', 'index.php?abds_seo_sitemap=1', 'top' );
	}

	/**
	 * Whitelists the sitemap query var so WordPress's rewrite parsing
	 * doesn't strip it.
	 *
	 * @param array $vars Existing public query vars.
	 * @return array
	 */
	public function add_query_var( array $vars ): array {
		$vars[] = 'abds_seo_sitemap';

		return $vars;
	}

	/**
	 * Disables WordPress core's own /wp-sitemap.xml while this plugin's own
	 * sitemap is ACTUALLY live, so a site never carries two — but never at
	 * the cost of a site having zero sitemaps. Confirmed live bug
	 * (neborak.com.ua): the rewrite rule this depends on only takes effect
	 * after a flush, and on a site that updates in place the flush could
	 * silently stop firing (see ABDS_SEO_Rewrite_Flush's docblock for the
	 * exact mechanism) — this filter used to disable core's sitemap
	 * unconditionally whenever a competitor wasn't detected, regardless of
	 * whether the plugin's own rule had actually taken effect, leaving the
	 * site with no working sitemap at all. Now checks the real,
	 * live rewrite rules for the plugin's own pattern before disabling
	 * core's; if it isn't there, core's sitemap stays enabled as a
	 * fallback — a site should never be worse off for having this plugin
	 * installed than for not having it. Left alone (returns the incoming
	 * value untouched) when suppressed by a competitor — its own sitemap
	 * handling should not be second-guessed here.
	 *
	 * @param bool $enabled Whether wp-sitemap.xml is currently enabled.
	 * @return bool
	 */
	public function maybe_disable_core_sitemap( $enabled ) {
		if ( $this->is_suppressed() ) {
			return $enabled;
		}

		return $this->own_rewrite_rule_is_live() ? false : $enabled;
	}

	/**
	 * Whether the plugin's own /sitemap.xml rewrite rule is actually
	 * registered in WordPress's compiled rewrite rules right now — the
	 * ground truth for whether a request to /sitemap.xml will really reach
	 * maybe_serve_sitemap(), not just whether add_rewrite_rule() was CALLED
	 * this request (WordPress only picks up a newly added rule after a
	 * flush persists it to the rewrite_rules option).
	 *
	 * @return bool
	 */
	protected function own_rewrite_rule_is_live(): bool {
		$rules = get_option( 'rewrite_rules' );

		return is_array( $rules ) && array_key_exists( '^sitemap\.xml$', $rules );
	}

	/**
	 * Adds a Sitemap: line to the virtual robots.txt so search engines can
	 * discover /sitemap.xml without waiting to find a link to it — confirmed
	 * missing entirely (neborak.com.ua had no Sitemap: line at all). Only
	 * when the plugin's own sitemap is actually live, same ground-truth
	 * check as maybe_disable_core_sitemap() — never advertises a URL that
	 * would 404.
	 *
	 * @param string $output Existing robots.txt content.
	 * @return string
	 */
	public function add_sitemap_line( $output ) {
		if ( $this->is_suppressed() || ! $this->own_rewrite_rule_is_live() ) {
			return $output;
		}

		return rtrim( (string) $output ) . "\nSitemap: " . home_url( '/sitemap.xml' ) . "\n";
	}

	/**
	 * Serves the cached sitemap XML when the rewrite rule matched. 404s
	 * (via WordPress's own not-found handling) when suppressed, so a
	 * competitor's real sitemap — if it also claims /sitemap.xml — isn't
	 * shadowed by an empty response from this plugin.
	 */
	public function maybe_serve_sitemap(): void {
		if ( '1' !== get_query_var( 'abds_seo_sitemap' ) ) {
			return;
		}

		if ( $this->is_suppressed() ) {
			global $wp_query;
			$wp_query->set_404();
			status_header( 404 );
			return;
		}

		header( 'Content-Type: application/xml; charset=UTF-8' );
		// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- get_cached_xml()/ABDS_SEO_Sitemap_Generator already escape every dynamic value (esc_url()/esc_html()) while assembling the XML string itself.
		echo $this->get_cached_xml();
		exit;
	}

	/**
	 * Returns the cached sitemap XML, regenerating (and re-caching) it
	 * first if there's no valid cache.
	 *
	 * @return string
	 */
	public function get_cached_xml(): string {
		$cached = get_transient( self::TRANSIENT_KEY );
		if ( is_string( $cached ) ) {
			return $cached;
		}

		return $this->regenerate();
	}

	/**
	 * Forces a fresh build, re-caches it, and records when it happened —
	 * used by both a stale-cache read and the REST "regenerate" action.
	 *
	 * @return string
	 */
	public function regenerate(): string {
		$xml = ABDS_SEO_Sitemap_Generator::generate();

		set_transient( self::TRANSIENT_KEY, $xml, self::TRANSIENT_TTL );
		update_option( self::LAST_GENERATED_OPTION, time() );

		return $xml;
	}

	/**
	 * Drops the cached sitemap so the next request rebuilds it. Hooked to
	 * every content change that could affect sitemap membership.
	 */
	public function invalidate_cache(): void {
		delete_transient( self::TRANSIENT_KEY );
	}

	/**
	 * A status snapshot for the Indexing screen's Sitemap tab: whether
	 * output is currently suppressed, how many URLs the cached (or
	 * freshly built) sitemap holds, and when it was last generated.
	 *
	 * @return array{status:string,url_count:int,last_generated:int,sitemap_url:string}
	 */
	public function status(): array {
		if ( $this->is_suppressed() ) {
			return array(
				'status'         => 'suppressed',
				'url_count'      => 0,
				'last_generated' => 0,
				'sitemap_url'    => home_url( '/sitemap.xml' ),
			);
		}

		$xml = $this->get_cached_xml();

		return array(
			'status'         => 'active',
			'url_count'      => substr_count( $xml, '<loc>' ),
			'last_generated' => (int) get_option( self::LAST_GENERATED_OPTION, 0 ),
			'sitemap_url'    => home_url( '/sitemap.xml' ),
		);
	}

	/**
	 * Whether sitemap output must be suppressed: a competitor SEO plugin
	 * is active.
	 *
	 * @return bool
	 */
	protected function is_suppressed(): bool {
		return $this->compat->has_active_competitor();
	}
}
