import { registerPlugin } from '@wordpress/plugins';
import { PluginSidebar, PluginSidebarMoreMenuItem } from '@wordpress/edit-post';
import { __ } from '@wordpress/i18n';
import AbdsSeoSidebar, { PrePublishWarning } from './sidebar';

import './style.css';

const PLUGIN_NAME = 'abds-seo-sidebar';
const PLUGIN_ICON = 'chart-line';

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
