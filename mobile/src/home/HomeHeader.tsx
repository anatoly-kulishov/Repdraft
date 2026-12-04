import { useMemo } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import {
	Moon,
	Sun,
	User as UserRound
} from 'phosphor-react-native';
import { useLocale } from '../state/locale';
import { useAppColors, useAppTheme } from '../state/theme';
import { fontFamily, space, touchMin, type ColorPalette } from '../theme';

type Props = {
	avatarUrl: string | null;
	/** Null for guests: web shows the plan subtitle instead of a greeting. */
	greeting: string | null;
};

/** Greeting row: avatar, greeting and the light/dark theme toggle. */
export function HomeHeader({ avatarUrl, greeting }: Props) {
	const { tt } = useLocale();
	const { mode, cycleMode } = useAppTheme();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);

	return (
		<View style={styles.row}>
			{avatarUrl ? (
				<Image source={{ uri: avatarUrl }} style={styles.avatar} />
			) : (
				<View style={[styles.avatar, styles.avatarFallback]}>
					<UserRound size={18} color={colors.text} weight="bold" />
				</View>
			)}
			{greeting ? (
				<Text style={styles.greeting} numberOfLines={1}>
					{greeting}
				</Text>
			) : (
				<View style={styles.greeting} />
			)}
			<Pressable
				accessibilityRole="button"
				accessibilityLabel={tt('settings.theme')}
				hitSlop={4}
				style={({ pressed }) => [styles.themeBtn, pressed && styles.pressed]}
				onPress={cycleMode}
			>
				{mode === 'dark' ? (
					<Sun color={colors.mutedSoft} size={18} weight="bold" />
				) : (
					<Moon color={colors.mutedSoft} size={18} weight="bold" />
				)}
			</Pressable>
		</View>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		row: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: space.md,
			minHeight: touchMin
		},
		avatar: {
			width: touchMin,
			height: touchMin,
			borderRadius: touchMin / 2,
			backgroundColor: colors.panel,
			borderWidth: 1,
			borderColor: colors.borderGlass
		},
		avatarFallback: {
			alignItems: 'center',
			justifyContent: 'center'
		},
		greeting: {
			color: colors.text,
			flex: 1,
			fontSize: 17,
			lineHeight: 22,
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			letterSpacing: -0.3
		},
		themeBtn: {
			width: touchMin,
			height: touchMin,
			borderRadius: touchMin / 2,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			backgroundColor: colors.panel,
			alignItems: 'center',
			justifyContent: 'center'
		},
		pressed: { opacity: 0.85 }
	});
}
