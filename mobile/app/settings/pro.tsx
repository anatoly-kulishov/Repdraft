import { useCallback, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import {
	Camera,
	CrownSimple,
	ChatCircleDots,
	Sparkle,
	Lightning
} from 'phosphor-react-native';
import { proFromAppMetadata } from '@repdraft/domain/entitlement';
import { billingSubscribeUrl, fetchBillingStatus } from '../../src/auth/accountApi';
import { PrimaryButton } from '../../src/components/PrimaryButton';
import { getSupabase } from '../../src/auth/supabase';
import { webOrigin } from '../../src/catalog/mediaUrl';
import { useLocale } from '../../src/state/locale';
import { useAppColors } from '../../src/state/theme';
import { fontFamily, space, type ColorPalette } from '../../src/theme';
import { useBottomChromePad } from '../../src/layout/safe';

export default function SettingsProScreen() {
	const { tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const bottomPad = useBottomChromePad(space.lg);
	const [showPro, setShowPro] = useState(false);
	const [proUntilLabel, setProUntilLabel] = useState<string | null>(null);
	const [checkoutReady, setCheckoutReady] = useState<boolean | null>(null);

	useFocusEffect(
		useCallback(() => {
			void (async () => {
				const sb = getSupabase();
				if (!sb) {
					setShowPro(false);
					setProUntilLabel(null);
					setCheckoutReady(false);
					return;
				}
				const { data } = await sb.auth.getUser();
				const meta = proFromAppMetadata(
					data.user?.app_metadata as Record<string, unknown> | undefined
				);
				const remote = await fetchBillingStatus();
				setShowPro(remote?.pro ?? meta.pro);
				setProUntilLabel(remote?.currentPeriodEnd ?? meta.proUntil);
				try {
					const res = await fetch(`${webOrigin()}/api/billing/checkout`, {
						headers: { Accept: 'application/json' }
					});
					const body = (await res.json()) as { available?: boolean };
					setCheckoutReady(Boolean(body.available));
				} catch {
					setCheckoutReady(false);
				}
			})();
		}, [])
	);

	const feedbackUrl = `${webOrigin()}/feedback`;

	return (
		<ScrollView
			style={styles.scroll}
			contentContainerStyle={[styles.root, { paddingBottom: bottomPad }]}
		>
			<View style={styles.card}>
				<View style={styles.head}>
					<CrownSimple color={colors.accent} size={22} weight="bold" />
					<View style={styles.headText}>
						<View style={styles.titleRow}>
							<Text style={styles.title}>{tt('billing.title')}</Text>
							{showPro ? (
								<View style={styles.badge}>
									<Text style={styles.badgeText}>{tt('billing.activeBadge')}</Text>
								</View>
							) : null}
						</View>
						<Text style={styles.hint}>
							{showPro
								? proUntilLabel
									? tt('billing.activeUntil', { date: proUntilLabel.slice(0, 10) })
									: tt('billing.active')
								: checkoutReady
									? tt('billing.lead')
									: tt('billing.earlyAccessLead')}
						</Text>
					</View>
				</View>
				<View style={styles.feature}>
					<View style={styles.featureIcon}>
						<Sparkle color={colors.accent} size={16} weight="bold" />
					</View>
					<Text style={styles.featureText}>{tt('billing.benefitAi')}</Text>
				</View>
				<View style={styles.feature}>
					<View style={styles.featureIcon}>
						<ChatCircleDots color={colors.accent} size={16} weight="bold" />
					</View>
					<Text style={styles.featureText}>{tt('billing.benefitCoach')}</Text>
				</View>
				<View style={styles.feature}>
					<View style={styles.featureIcon}>
						<Camera color={colors.accent} size={16} weight="bold" />
					</View>
					<Text style={styles.featureText}>{tt('billing.benefitRecognize')}</Text>
				</View>
				<View style={styles.feature}>
					<View style={styles.featureIcon}>
						<Lightning color={colors.accent} size={16} weight="bold" />
					</View>
					<Text style={styles.featureText}>{tt('billing.benefitLimits')}</Text>
				</View>
				{!showPro ? (
					checkoutReady ? (
						<>
							<Text style={styles.hint}>{tt('billing.openOnWebHint')}</Text>
							<PrimaryButton
								label={tt('billing.openOnWeb')}
								onPress={() => void WebBrowser.openBrowserAsync(billingSubscribeUrl())}
							/>
						</>
					) : (
						<>
							<Text style={styles.hint}>{tt('billing.earlyAccessNote')}</Text>
							<PrimaryButton
								label={tt('billing.manualProCta')}
								variant="ghost"
								onPress={() => void WebBrowser.openBrowserAsync(feedbackUrl)}
							/>
						</>
					)
				) : null}
			</View>
		</ScrollView>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		scroll: { flex: 1, backgroundColor: colors.bg },
		root: {
			paddingTop: space.lg,
			paddingHorizontal: space.page
		},
		card: {
			borderWidth: 1,
			borderColor: colors.border,
			borderLeftWidth: 3,
			borderLeftColor: colors.accent,
			borderRadius: 16,
			padding: space.md,
			gap: 14,
			backgroundColor: colors.panel
		},
		head: { flexDirection: 'row', gap: 10, alignItems: 'flex-start' },
		headText: { flex: 1, gap: 4 },
		titleRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
		title: { fontFamily: fontFamily.bold, fontSize: 18, color: colors.text },
		badge: {
			paddingHorizontal: 8,
			paddingVertical: 2,
			borderRadius: 999,
			backgroundColor: colors.accent,
			minHeight: 24,
			justifyContent: 'center'
		},
		badgeText: {
			fontFamily: fontFamily.bold,
			fontSize: 11,
			letterSpacing: 0.3,
			textTransform: 'uppercase',
			color: colors.accentInk ?? '#fff'
		},
		hint: { fontFamily: fontFamily.regular, fontSize: 13, color: colors.muted },
		feature: {
			flexDirection: 'row',
			gap: 10,
			alignItems: 'center',
			minHeight: 44,
			paddingTop: 8,
			borderTopWidth: StyleSheet.hairlineWidth,
			borderTopColor: colors.border
		},
		featureIcon: {
			width: 28,
			height: 28,
			borderRadius: 999,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: colors.accentDim
		},
		featureText: { flex: 1, fontFamily: fontFamily.medium, fontSize: 14, color: colors.text }
	});
}
