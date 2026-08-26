<?php
/**
 * R1 v1: single service answering "what is this URL/object's actual SEO
 * policy right now" — {index, follow, canonical, in_sitemap, schema_type}
 * — via a Global -> Type -> Object cascade. Deliberately a pure reporter
 * of today's real behavior (WP defaults + what the plugin currently does),
 * not a new decision-maker: nothing in the plugin consumes this yet
 * (frontend output, sitemap, and JSON-LD stay exactly as they are in R1).
 * R2-R4 wire real consumers to it and add genuine per-type/per-object
 * override UI (Search Appearance, Schema); this class is the rails that
 * work rides on, not the vehicle itself.
 *
 * Coordinator decision (R1 plan sign-off): the "index"/"follow" fields DO
 * honor the already-stored-but-currently-inert _abds_seo_noindex /
 * _abds_seo_nofollow post meta (written by competitor-plugin migration,
 * never read back out anywhere else in the plugin today) — reporting the
 * real stored intent is more correct than ignoring it, and it changes no
 * output in R1 since nothing consumes this class yet. This means: once R2
 * wires a real consumer (e.g. frontend meta-robots output) to this engine,
 * long-migrated noindex values will start taking effect on the live site
 * for the first time — a deliberate activation, not a surprise, and it
 * must be called out explicitly in that release's own report.
 *
 * Split into a pure cascade (resolve_from_raw(), WP-free, unit-tested like
 * ABDS_SEO_Meta_Builder) and a thin WP-aware gatherer (resolve(), accepts
 * a WP_Post, a post ID, or a URL) that feeds it — same split this codebase
 * already uses between ABDS_SEO_Meta_Builder and ABDS_SEO_Frontend_Output.
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Resolves the current effective SEO policy for a URL or object.
 */
class ABDS_SEO_Policy_Engine {

	/**
	 * WP-aware entrypoint: accepts a WP_Post, a post ID, or a URL, gathers
	 * today's actual Global/Type/Object values via read-only WP calls, and
	 * returns the resolved policy. Not hooked to anything and not called by
	 * any other class in R1 — a URL that doesn't resolve to a post (e.g. an
	 * archive/search page, or one wp_delete_post() has already removed)
	 * still gets a real answer, just Global-only (no post-level meta or
	 * per-post canonical override applies to something that isn't a post).
	 *
	 * @param WP_Post|int|string $url_or_object A post object/ID, or a URL string.
	 * @return array{index: bool, follow: bool, canonical: string, in_sitemap: bool, schema_type: string}
	 */
	public static function resolve( $url_or_object ): array {
		$post = self::resolve_post( $url_or_object );

		$raw = array(
			'blog_public'   => '0' !== (string) get_option( 'blog_public' ),
			'post_type'     => $post instanceof WP_Post ? $post->post_type : '',
			'noindex_meta'  => $post instanceof WP_Post && '1' === (string) get_post_meta( $post->ID, '_abds_seo_noindex', true ),
			'nofollow_meta' => $post instanceof WP_Post && '1' === (string) get_post_meta( $post->ID, '_abds_seo_nofollow', true ),
			'seo_canonical' => $post instanceof WP_Post ? (string) get_post_meta( $post->ID, '_abds_seo_canonical', true ) : '',
			'wp_canonical'  => $post instanceof WP_Post ? (string) wp_get_canonical_url( $post ) : '',
		);

		return self::resolve_from_raw( $raw );
	}

	/**
	 * The actual Global -> Type -> Object cascade, given already-gathered
	 * raw values. Pure: no WP calls, unit-tested directly (mirrors
	 * ABDS_SEO_Meta_Builder's pattern).
	 *
	 * Every key of $raw is optional and defaults to the least-restrictive/
	 * empty value so a partial array still resolves: blog_public (bool),
	 * post_type (string), noindex_meta (bool), nofollow_meta (bool),
	 * seo_canonical (string), wp_canonical (string).
	 *
	 * @param array $raw Raw gathered values, see above for the shape.
	 * @return array{index: bool, follow: bool, canonical: string, in_sitemap: bool, schema_type: string}
	 */
	public static function resolve_from_raw( array $raw ): array {
		$blog_public   = (bool) ( $raw['blog_public'] ?? true );
		$post_type     = (string) ( $raw['post_type'] ?? '' );
		$noindex_meta  = (bool) ( $raw['noindex_meta'] ?? false );
		$nofollow_meta = (bool) ( $raw['nofollow_meta'] ?? false );
		$seo_canonical = trim( (string) ( $raw['seo_canonical'] ?? '' ) );
		$wp_canonical  = (string) ( $raw['wp_canonical'] ?? '' );

		// Global layer: WP core's own "discourage search engines" setting is
		// the one site-wide override nothing else can undo. Object layer:
		// the migrated-but-previously-inert noindex meta, see class docblock.
		$index  = $blog_public && ! $noindex_meta;
		$follow = ! $nofollow_meta;

		$canonical = '' !== $seo_canonical ? $seo_canonical : $wp_canonical;

		// WP core's own default sitemap behavior: an object is included
		// unless it's noindex. No plugin sitemap exists to differ from this.
		$in_sitemap = $index;

		return array(
			'index'       => $index,
			'follow'      => $follow,
			'canonical'   => $canonical,
			'in_sitemap'  => $in_sitemap,
			'schema_type' => self::resolve_schema_type( $post_type ),
		);
	}

	/**
	 * Type layer for schema_type: faithfully reports today's actual JSON-LD
	 * output, which ABDS_SEO_Meta_Builder::build_article_schema() hardcodes
	 * to 'Article' for every post type with no branching — this does NOT
	 * invent new per-type schema logic (that's R4's Schema graph work).
	 * $post_type is accepted (not just ignored) so the signature already
	 * matches what a real per-type answer will need once R4 lands.
	 *
	 * @param string $post_type Post type slug (currently unused).
	 * @return string
	 */
	protected static function resolve_schema_type( string $post_type ): string {
		unset( $post_type );

		return 'Article';
	}

	/**
	 * Resolves the input to a WP_Post when possible: passes a WP_Post
	 * through, looks a post ID up, or resolves a URL via WP core's own
	 * url_to_postid(). Returns null for anything that doesn't resolve to a
	 * post (non-post URL, deleted post, malformed input) — resolve() treats
	 * that as "Global layer only", not an error.
	 *
	 * @param WP_Post|int|string $url_or_object A post object/ID, or a URL string.
	 * @return WP_Post|null
	 */
	protected static function resolve_post( $url_or_object ): ?WP_Post {
		if ( $url_or_object instanceof WP_Post ) {
			return $url_or_object;
		}

		if ( is_int( $url_or_object ) ) {
			$post = get_post( $url_or_object );

			return $post instanceof WP_Post ? $post : null;
		}

		if ( is_string( $url_or_object ) && '' !== trim( $url_or_object ) ) {
			$post_id = url_to_postid( $url_or_object );

			return $post_id > 0 ? self::resolve_post( $post_id ) : null;
		}

		return null;
	}
}
