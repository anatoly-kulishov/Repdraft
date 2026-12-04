import type { ReactNode } from 'react';
import { useMemo } from 'react';
import {
	KeyboardAvoidingView,
	Modal,
	Platform,
	Pressable,
	StyleSheet,
	View,
	type StyleProp,
	type ViewStyle
} from 'react-native';
import { useBottomChromePad } from '../layout/safe';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { radius, space, type ColorPalette } from '../theme';

type Props = {
	/** Mirror web `open`. */
	open: boolean;
	onDismiss?: () => void;
	/** When false, backdrop tap does not dismiss (escape still calls onRequestClose → onDismiss). */
	dismissible?: boolean;
	/** Slightly taller lift for keyboard-heavy sheets. */
	raised?: boolean;
	/** Optional a11y label for the sheet card. */
	label?: string | null;
	children: ReactNode;
	/** Footer row (primary/secondary actions), like web `actions` snippet. */
	actions?: ReactNode;
	contentStyle?: StyleProp<ViewStyle>;
	/** Max height of the card (default 78%). */
	maxHeight?: `${number}%` | number;
	/**
	 * Pin card height to `maxHeight` so nested FlatList/ScrollView can scroll
	 * without waiting for keyboard focus / KeyboardAvoidingView shrink.
	 */
	fillMaxHeight?: boolean;
};

/**
 * Shared bottom sheet shell (web `BottomSheet.svelte` twin).
 * Modal + scrim + card + safe-area pad. Feature sheets compose content inside.
 */
export function BottomSheet({
	open,
	onDismiss,
	dismissible = true,
	raised = false,
	label,
	children,
	actions,
	contentStyle,
	maxHeight = '78%',
	fillMaxHeight = false
}: Props) {
	const { tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const bottomPad = useBottomChromePad(space.lg);

	function requestClose() {
		onDismiss?.();
	}

	function onBackdrop() {
		if (!dismissible) return;
		requestClose();
	}

	return (
		<Modal visible={open} animationType="slide" transparent onRequestClose={requestClose}>
			<KeyboardAvoidingView
				style={styles.host}
				behavior={Platform.OS === 'ios' ? 'padding' : undefined}
			>
				<Pressable
					accessibilityRole="button"
					accessibilityLabel={tt('common.close')}
					style={styles.backdrop}
					onPress={onBackdrop}
				/>
				<View
					accessibilityLabel={label ?? undefined}
					style={[
						styles.card,
						raised && styles.cardRaised,
						{ paddingBottom: bottomPad, maxHeight },
						fillMaxHeight ? { height: maxHeight } : null,
						contentStyle
					]}
				>
					<View style={styles.handle} />
					{children}
					{actions ? <View style={styles.actions}>{actions}</View> : null}
				</View>
			</KeyboardAvoidingView>
		</Modal>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		host: {
			flex: 1,
			justifyContent: 'flex-end',
			paddingHorizontal: space.md
		},
		backdrop: {
			...StyleSheet.absoluteFill,
			backgroundColor: colors.overlayScrim
		},
		card: {
			backgroundColor: colors.panel,
			borderRadius: radius.xl,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			paddingHorizontal: space.lg,
			paddingTop: space.md,
			gap: space.md,
			marginBottom: space.sm,
			overflow: 'hidden',
			flexDirection: 'column',
			...Platform.select({
				ios: {
					shadowColor: '#000',
					shadowOpacity: 0.35,
					shadowRadius: 24,
					shadowOffset: { width: 0, height: 12 }
				},
				android: { elevation: 16 }
			})
		},
		cardRaised: {
			backgroundColor: colors.bg
		},
		handle: {
			alignSelf: 'center',
			width: 36,
			height: 4,
			borderRadius: radius.pill,
			backgroundColor: colors.borderStrong,
			marginBottom: 2,
			opacity: 0.7
		},
		actions: {
			gap: space.sm,
			paddingTop: space.xs
		}
	});
}
