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
	 * Caches the real, loopback-verified answer to "does /sitemap.xml
	 * actually serve XML right now" — same TTL class as
	 * ABDS_SEO_Robots_Txt_Checker's own loopback cache, so a real
	 * regression (something starts intercepting the URL) is never
	 * invisible for longer than an hour, and a healthy site isn't hit
	 * with a live HTTP request on every page load.
	 */
	const VERIFIED_TRANSIENT_KEY = 'abds_seo_sitemap_verified';
	const VERIFIED_TRANSIENT_TTL = HOUR_IN_SECONDS;

	/**
	 * Query arg stamped on the plugin's own loopback verification request
	 * so that request can recognize itself and skip re-verifying (which
	 * would otherwise recurse: wp_sitemaps_enabled fires on every
	 * request's init, including the loopback request itself).
	 */
	const PROBE_QUERY_ARG = 'abds_seo_sitemap_probe';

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

		// permalink_structure_changed fires when an admin re-saves Permalinks
		// in wp-admin — exactly the action already tried, by hand, on
		// neborak.com.ua. Forcing a fresh verification right then (instead
		// of waiting out VERIFIED_TRANSIENT_TTL) means that if whatever's
		// intercepting /sitemap.xml there ever gets resolved, the very next
		// permalinks save is enough to bring core's sitemap and the
		// robots.txt line back in sync with reality, not up to an hour later.
		$loader->add_action( 'permalink_structure_changed', $this, 'invalidate_verified_cache' );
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
	 * the cost of a site having zero sitemaps.
	 *
	 * Confirmed live bug (neborak.com.ua), and worse than first understood:
	 * checking that the rewrite rule merely EXISTS in the rewrite_rules
	 * option (the previous version of this check) is not the same claim as
	 * "a request to /sitemap.xml actually gets XML back" — on that site
	 * something ahead of this plugin (candidates: Polylang, iDance Site
	 * Builder, the theme — under investigation) intercepts /sitemap.xml and
	 * sends it to /wp-sitemap.xml before this plugin's handler ever runs,
	 * while the rule itself stays present in the option the whole time. The
	 * old check would see the key and confidently disable core's sitemap
	 * anyway, leaving the site with neither. Now asks the one question that
	 * actually matters — own_sitemap_is_actually_serving() — a real,
	 * cached loopback request to the plugin's own /sitemap.xml, same
	 * pattern ABDS_SEO_Robots_Txt_Checker already uses for /robots.txt.
	 * Left alone (returns the incoming value untouched) when suppressed by
	 * a competitor — its own sitemap handling should not be second-guessed
	 * here.
	 *
	 * @param bool $enabled Whether wp-sitemap.xml is currently enabled.
	 * @return bool
	 */
	public function maybe_disable_core_sitemap( $enabled ) {
		if ( $this->is_suppressed() || $this->is_probe_request() ) {
			return $enabled;
		}

		return $this->own_sitemap_is_actually_serving() ? false : $enabled;
	}

	/**
	 * Whether a request to /sitemap.xml actually gets a real sitemap back
	 * right now — the ground truth for both maybe_disable_core_sitemap()
	 * and add_sitemap_line(), replacing the old array_key_exists() check on
	 * the rewrite_rules option (see maybe_disable_core_sitemap()'s docblock
	 * for why that check lied on neborak.com.ua: the key can be present
	 * while something else still intercepts the actual request). Cached —
	 * a live HTTP round trip on every page load would be its own
	 * regression.
	 *
	 * @return bool
	 */
	protected function own_sitemap_is_actually_serving(): bool {
		$cached = get_transient( self::VERIFIED_TRANSIENT_KEY );
		if ( false !== $cached ) {
			return '1' === $cached;
		}

		$verified = $this->probe_sitemap_response();
		set_transient( self::VERIFIED_TRANSIENT_KEY, $verified ? '1' : '0', self::VERIFIED_TRANSIENT_TTL );

		return $verified;
	}

	/**
	 * The actual loopback request: fetches the site's own /sitemap.xml and
	 * confirms it is a real 200 XML response, not merely reachable. A 200
	 * with an HTML body (an interceptor's redirect target, a theme 404
	 * page that returns 200, a caching layer's error page) is treated as
	 * NOT live — the point of this check is to catch exactly that kind of
	 * false positive, not just any 200.
	 *
	 * Deliberate scope boundary, not an oversight: this catches bug class
	 * #1 -- something ahead of the plugin intercepts the request entirely,
	 * so the response is wrong at the transport level (wrong code, wrong
	 * content-type, an HTML body). It does NOT and cannot catch bug class
	 * #2 -- a response that is genuinely 200 and genuinely valid XML, but
	 * incomplete (e.g. missing a language's URLs under Polylang, see the
	 * planned 0.13.0 language-aware generator). Nothing here should be
	 * read as covering that second class; it needs the sitemap's actual
	 * contents inspected, which this transport-level check never does.
	 *
	 * Stamped with PROBE_QUERY_ARG so the request this triggers can
	 * recognize itself via is_probe_request() and skip re-verifying —
	 * without that, wp_sitemaps_enabled firing on the loopback request's
	 * own init hook would recurse into another loopback request,
	 * indefinitely.
	 *
	 * @return bool
	 */
	protected function probe_sitemap_response(): bool {
		$url = add_query_arg( self::PROBE_QUERY_ARG, '1', home_url( '/sitemap.xml' ) );

		$response = wp_remote_get( $url, array( 'timeout' => 3 ) );

		if ( is_wp_error( $response ) || 200 !== (int) wp_remote_retrieve_response_code( $response ) ) {
			return false;
		}

		$content_type = (string) wp_remote_retrieve_header( $response, 'content-type' );
		if ( false === stripos( $content_type, 'xml' ) ) {
			return false;
		}

		$body = ltrim( (string) wp_remote_retrieve_body( $response ) );

		return 0 === stripos( $body, '<?xml' );
	}

	/**
	 * Whether the current request is the plugin's own loopback verification
	 * probe, not a real visitor or crawler request — see
	 * probe_sitemap_response()'s docblock for why this guard exists.
	 *
	 * @return bool
	 */
	protected function is_probe_request(): bool {
		// phpcs:ignore WordPress.Security.NonceVerification.Recommended -- read-only recursion guard on the plugin's own outbound loopback request, not user input driving any state change.
		return isset( $_GET[ self::PROBE_QUERY_ARG ] );
	}

	/**
	 * Adds a Sitemap: line to the virtual robots.txt so search engines can
	 * discover /sitemap.xml without waiting to find a link to it — confirmed
	 * missing entirely (neborak.com.ua had no Sitemap: line at all, for the
	 * unrelated reason that the plugin's sitemap was never live there to
	 * begin with). Only when the plugin's own sitemap is actually live,
	 * same ground-truth check as maybe_disable_core_sitemap() — never
	 * advertises a URL that would 404 or silently redirect elsewhere.
	 *
	 * @param string $output Existing robots.txt content.
	 * @return string
	 */
	public function add_sitemap_line( $output ) {
		if ( $this->is_suppressed() || $this->is_probe_request() || ! $this->own_sitemap_is_actually_serving() ) {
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
	 * Drops the cached loopback-verification result so the next check
	 * re-probes /sitemap.xml for real, instead of trusting a result that
	 * may predate whatever changed. Kept separate from invalidate_cache():
	 * that one reacts to content changes (the sitemap's own membership),
	 * this one reacts to routing changes (whether the URL resolves at all).
	 */
	public function invalidate_verified_cache(): void {
		delete_transient( self::VERIFIED_TRANSIENT_KEY );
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
