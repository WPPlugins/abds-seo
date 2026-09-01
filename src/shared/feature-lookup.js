/**
 * Shared feature-presentation lookup (F1.3 consolidation). Both the free
 * and Pro admin bundles render locked-feature teasers from the same
 * localized `window.abdsSeoLicense.features` array — this used to be two
 * independently-written lookup functions (the free bundle's own
 * findFeature(), and the Pro bundle's own copy inside its
 * mountWhenUnlocked() helper) reading identical data. One shared module
 * now backs both, imported by each bundle's own build.
 */

/**
 * Looks up a feature's presentation entry by key from the localized
 * license data (window.abdsSeoLicense, set by
 * ABDS_SEO_Admin::enqueue_assets() via ABDS_SEO_Feature_Presentation::describe()).
 *
 * @param {string} key Feature key.
 * @return {Object|null} The feature entry, or null when not found or the
 *                        localized data was never set.
 */
export function findFeature( key ) {
	const license =
		( typeof window !== 'undefined' && window.abdsSeoLicense ) || {};
	const features = license.features || [];

	return features.find( ( f ) => f.key === key ) || null;
}
