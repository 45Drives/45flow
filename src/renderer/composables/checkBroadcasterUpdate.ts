import { Notification, pushNotification } from '@45drives/houston-common-ui'
import { BACKGROUND_REQUEST } from '../background-request'
import { clientVersionHeaders } from '../compat'
import { useConnections } from './useConnections'
import { useUpgradeReadiness } from './useUpgradeReadiness'

/**
 * Background check for houston-broadcaster package updates via the server API.
 * Fires after login or license activation — never blocks the user.
 */
export async function checkBroadcasterUpdateInBackground(apiBase: string, token: string, serverName: string, licenseExpiryNotified: boolean) {
    try {
        const hdrs = { 'Authorization': `Bearer ${token}`, ...clientVersionHeaders(), ...BACKGROUND_REQUEST };

        const res = await fetch(`${apiBase}/api/admin/broadcaster-update-check`, { headers: hdrs });
        if (!res.ok) {
            window.appLog?.warn('broadcaster-update-check.http-error', { status: res.status });
            return;
        }

        const data = await res.json();
        window.appLog?.info('broadcaster-update-check.result', data);

        // Entitlement expired — server won't offer updates
        if (data.entitlementExpired) {
            window.appLog?.info('broadcaster-update-check.entitlement-expired', { expiresAt: data.expiresAt });
            if (!licenseExpiryNotified) {
                pushNotification(new Notification(
                    'Update Entitlement Expired',
                    `Your update entitlement expired on ${data.expiresAt ? new Date(data.expiresAt).toLocaleDateString() : 'N/A'}. Renew your license to receive server updates.`,
                    'warning',
                    15000,
                ));
            }
            return;
        }

        if (!data.updateAvailable) return;

        const msg = `Broadcaster update available: ${data.installedVersion ?? '?'} → ${data.candidateVersion ?? '?'}. Review storage, sign-in, network and runtime safety before installing.`;
        const notif = new Notification(`Server Update Available - ${serverName}`, msg, 'warning', 15000);

        notif.addAction('Review upgrade', async () => {
            const current = useConnections().connections.find(connection => connection.baseUrl === apiBase
                && connection.status === 'connected' && connection.token);
            if (!current) {
                pushNotification(new Notification('Sign in to review upgrade',
                    `Reconnect to ${serverName} before reviewing its update.`, 'warning', 10000));
                return;
            }
            // Dismiss the "update available" notification immediately
            notif.remove();

            await useUpgradeReadiness().openUpgradeReview({ apiBase, token: current.token, serverName,
                targetVersion: typeof data.candidateVersion === 'string' ? data.candidateVersion : '' });
        }, false);

        pushNotification(notif);
    } catch (err) {
        // Completely non-blocking — just log and move on
        window.appLog?.warn('broadcaster-update-check.error', { error: err instanceof Error ? err.message : String(err) });
    }
}
