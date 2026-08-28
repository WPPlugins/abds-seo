<?php
/**
 * Indexing screen (R2, F2.6): a client-side-tabbed React screen — Sitemap
 * this build step, Robots.txt next. Same pattern as
 * admin/partials/search-appearance-page.php: the tab bar itself only ever
 * renders tabs the server says are ready (see
 * ABDS_SEO_Admin::enqueue_assets()'s abdsSeoIndexing.tabs), so a
 * mid-development state can never show an empty/dead tab (§104).
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

?>
<div class="wrap abds-seo-wrap">
	<h1><?php esc_html_e( 'ABDS SEO — Indexing', 'abds-seo' ); ?></h1>
	<div id="abds-seo-indexing-root"></div>
</div>
