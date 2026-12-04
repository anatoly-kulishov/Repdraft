import type { ReactNode } from 'react';
import { useMemo } from 'react';
import { Platform, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { BlurView } from 'expo-blur';
import { useAppColors, useAppTheme } from '../state/theme';
import { radius, space, type ColorPalette } from '../theme';

type Props = {
	children: ReactNode;
	style?: StyleProp<ViewStyle>;
	accent?: boolean;
	/** Skip blur on dense lists. Translucent fill + glass border still apply. */
	solid?: boolean;
};

/** #RRGGBB → rgba for translucent glass plates (web `--glass-panel-bg`). */
function withAlpha(hex: string, alpha: number): string {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
	const r = Number.parseInt(hex.slice(1, 3), 16);
	const g = Number.parseInt(hex.slice(3, 5), 16);
	const b = Number.parseInt(hex.slice(5, 7), 16);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Web `.panel` cousin: translucent plate, glass border, soft shadow.
 * Blur on iOS when not `solid`; Android stays translucent without blur (weak devices).
 */
export function Panel({ children, style, accent, solid }: Props) {
	const colors = useAppColors();
	const { mode } = useAppTheme();
	const light = mode === 'light';
	const styles = useMemo(() => makeStyles(colors, light), [colors, light]);
	const useBlur = !solid && Platform.OS === 'ios';

	return (
		<View style={[styles.panel, accent && styles.accent, style]}>
			{useBlur ? (
				<BlurView
					pointerEvents="none"
					intensity={18}
					tint={light ? 'light' : 'dark'}
					style={StyleSheet.absoluteFill}
				/>
			) : null}
			{children}
		</View>
	);
}

function makeStyles(colors: ColorPalette, light: boolean) {
	return StyleSheet.create({
		panel: {
			backgroundColor: withAlpha(colors.panel, light ? 0.88 : 0.78),
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			padding: space.lg,
			gap: space.sm,
			overflow: 'hidden',
			...Platform.select({
				ios: {
					shadowColor: light ? '#12141a' : '#000',
					shadowOpacity: light ? 0.05 : 0.28,
					shadowRadius: light ? 14 : 18,
					shadowOffset: { width: 0, height: light ? 4 : 8 }
				},
				android: { elevation: light ? 2 : 4 },
				default: {}
			})
		},
		accent: {
			borderColor: colors.accent,
			borderLeftWidth: 3
		}
	});
}
