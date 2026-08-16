<?php
/**
 * Local storage for the product license — kept entirely separate from the BYOK
 * key vault.
 *
 * This holds the ABDS product license key, the last known-good status from the
 * license server, and a stable per-install site instance hash. It reuses the
 * same encryption class as the vault (ABDS_SEO_AI_Crypto over wp_salt('auth'))
 * but its OWN options — never the provider vault's records — because a license
 * key and a user's BYOK provider key are two different credentials with
 * different trust models, and the brief requires they never mix.
 *
 * @package ABDS_SEO
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * License key + status + instance storage.
 */
class ABDS_SEO_License_Store {

	/**
	 * Encrypted license key.
	 */
	const OPTION_KEY = 'abds_seo_license_key';

	/**
	 * Cached last-known status from the server.
	 */
	const OPTION_STATUS = 'abds_seo_license_status';

	/**
	 * Stable per-install site instance hash (distinguishes dev/staging/prod
	 * behind one domain). Random, generated once, holds no sensitive data.
	 */
	const OPTION_INSTANCE = 'abds_seo_license_instance';

	/**
	 * Crypto (lazily built).
	 *
	 * @var ABDS_SEO_AI_Crypto|null
	 */
	protected $crypto;

	/**
	 * Encrypts and stores the license key.
	 *
	 * @param string $key Raw license key.
	 * @return bool
	 */
	public function store_key( string $key ): bool {
		return update_option( self::OPTION_KEY, $this->crypto()->encrypt( $key ), false );
	}

	/**
	 * Returns the decrypted license key, or '' when none/undecryptable.
	 *
	 * @return string
	 */
	public function get_key(): string {
		$blob = (string) get_option( self::OPTION_KEY, '' );
		if ( '' === $blob ) {
			return '';
		}

		return $this->crypto()->decrypt( $blob ) ?? '';
	}

	/**
	 * Whether a decryptable key is stored.
	 *
	 * @return bool
	 */
	public function has_key(): bool {
		return '' !== $this->get_key();
	}

	/**
	 * Masked key for display (never the raw value).
	 *
	 * @return string
	 */
	public function get_masked(): string {
		$key = $this->get_key();
		return '' === $key ? '' : ABDS_SEO_AI_Crypto::mask_key( $key );
	}

	/**
	 * Deletes the key and the cached status.
	 *
	 * @return bool
	 */
	public function delete_key(): bool {
		$this->clear_status();
		return delete_option( self::OPTION_KEY );
	}

	/**
	 * The cached license status, or an empty default.
	 *
	 * @return array
	 */
	public function get_status(): array {
		$status = get_option( self::OPTION_STATUS, array() );
		return is_array( $status ) ? $status : array();
	}

	/**
	 * Stores the cached license status.
	 *
	 * @param array $status Status payload.
	 */
	public function set_status( array $status ): void {
		update_option( self::OPTION_STATUS, $status, false );
	}

	/**
	 * Clears the cached status.
	 */
	public function clear_status(): void {
		delete_option( self::OPTION_STATUS );
	}

	/**
	 * Caches a definitive server verdict as the new last-known-good status,
	 * stamping the successful check time. Callers must only pass a verdict that
	 * is NOT a transport error — a failed check must leave the last good status
	 * (and its checked_at) untouched, which is what the grace period relies on.
	 *
	 * @param array $verdict A verdict from ABDS_SEO_License_Response::parse.
	 */
	public function cache_verdict( array $verdict ): void {
		$this->set_status(
			array(
				'status'       => (string) ( $verdict['status'] ?? '' ),
				'tier'         => $verdict['tier'] ?? null,
				'expires_at'   => $verdict['expires_at'] ?? null,
				'max_sites'    => $verdict['max_sites'] ?? null,
				'active_sites' => $verdict['active_sites'] ?? null,
				'checked_at'   => current_time( 'mysql', true ),
			)
		);
	}

	/**
	 * The stable site instance hash, generating and persisting it on first use.
	 *
	 * @return string 64-char hex.
	 */
	public function instance_hash(): string {
		$hash = (string) get_option( self::OPTION_INSTANCE, '' );

		if ( '' === $hash ) {
			// A random, opaque per-install identifier, generated once. It is
			// deliberately independent of every WordPress secret (no wp_salt(),
			// no auth key), so the value sent to the license server can neither
			// expose nor be derived from the site's authentication mechanism.
			$hash = hash( 'sha256', wp_generate_password( 64, false ) . microtime() . wp_rand( 0, PHP_INT_MAX ) );
			update_option( self::OPTION_INSTANCE, $hash, false );
		}

		return $hash;
	}

	/**
	 * Lazily-built crypto over the site's auth salt — the same derivation the
	 * BYOK vault uses, but applied to this store's own options.
	 *
	 * @return ABDS_SEO_AI_Crypto
	 */
	protected function crypto(): ABDS_SEO_AI_Crypto {
		if ( null === $this->crypto ) {
			$this->crypto = new ABDS_SEO_AI_Crypto( hash( 'sha256', wp_salt( 'auth' ), true ) );
		}

		return $this->crypto;
	}
}
