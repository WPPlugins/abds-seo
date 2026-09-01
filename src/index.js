import { registerPlugin } from '@wordpress/plugins';
import { PluginSidebar, PluginSidebarMoreMenuItem } from '@wordpress/edit-post';
import { __ } from '@wordpress/i18n';
import AbdsSeoSidebar, { PrePublishWarning } from './sidebar';

import './style.css';

const PLUGIN_NAME = 'abds-seo-sidebar';

// The block-grid mark (assets/icon.svg), monochrome silhouette — same glyph
// as the wp-admin menu icon (admin/class-abds-seo-admin.php's menu_icon()),
// but here as inline JSX so `currentColor` genuinely inherits Gutenberg's
// own icon colour (unlike a wp-admin menu icon, which is a CSS
// background-image and can't see the page's `color` at all).
const PLUGIN_ICON = (
	<svg
		xmlns="http://www.w3.org/2000/svg"
		viewBox="0 0 20 20"
		width="24"
		height="24"
	>
		<mask id="abds-seo-sidebar-icon-check">
			<rect
				x="10.8"
				y="10.8"
				width="5.3"
				height="5.3"
				rx="1.1"
				fill="#fff"
			/>
			<path
				d="M12.1 13.5 L13.2 14.6 L15.2 12.1"
				fill="none"
				stroke="#000"
				strokeWidth="1.3"
				strokeLinecap="round"
				strokeLinejoin="round"
			/>
		</mask>
		<rect
			x="3.9"
			y="3.9"
			width="5.3"
			height="5.3"
			rx="1.1"
			fill="currentColor"
		/>
		<rect
			x="10.8"
			y="3.9"
			width="5.3"
			height="5.3"
			rx="1.1"
			fill="currentColor"
		/>
		<rect
			x="3.9"
			y="10.8"
			width="5.3"
			height="5.3"
			rx="1.1"
			fill="currentColor"
		/>
		<rect
			x="10.8"
			y="10.8"
			width="5.3"
			height="5.3"
			rx="1.1"
			fill="currentColor"
			mask="url(#abds-seo-sidebar-icon-check)"
		/>
	</svg>
);

function AbdsSeoPlugin() {
	return (
		<>
			<PluginSidebarMoreMenuItem
				target={ PLUGIN_NAME }
				icon={ PLUGIN_ICON }
			>
				{ __( 'ABDS SEO', 'abds-seo' ) }
			</PluginSidebarMoreMenuItem>
			<PluginSidebar
				name={ PLUGIN_NAME }
				icon={ PLUGIN_ICON }
				title={ __( 'ABDS SEO', 'abds-seo' ) }
			>
				<AbdsSeoSidebar />
			</PluginSidebar>
			<PrePublishWarning />
		</>
	);
}

registerPlugin( PLUGIN_NAME, { render: AbdsSeoPlugin } );
