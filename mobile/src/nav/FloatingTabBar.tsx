import { BlurView } from 'expo-blur';
import {
	Barbell as Dumbbell,
	BookOpen,
	House,
	User as UserRound
} from 'phosphor-react-native';
import { useMemo } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import type { EdgeInsets } from 'react-native-safe-area-context';
import { TABBAR_FLOAT_GAP, TABBAR_INNER_H, TABBAR_INSET } from '../layout/safe';
import { useAppColors, useAppTheme } from '../state/theme';
import { fontFamily, radius, type ColorPalette } from '../theme';

/** Web `ICON_TAB` = 22. */
const ICON_TAB = 22;
/** Web `--tabbar-segment-r` ≈ 11. */
const SEGMENT_R = 11;
/** Web side pad `0.625rem`. */
const SIDE_PAD = 10;
/** Web inner max-width `24rem`. */
const INNER_MAX = 384;

const ROUTE_ICONS = {
	index: House,
	workouts: Dumbbell,
	exercises: BookOpen,
	profile: UserRound
} as const;

type RouteName = keyof typeof ROUTE_ICONS;

/**
 * Expo Router SDK 58 tabBar props (`emitter` + `navigateToTab`, not classic `navigation`).
 * Kept structural/loose so we do not depend on deep expo-router type paths.
 */
type FloatingTabBarProps = {
	state: {
		index: number;
		routes: readonly { key: string; name: string; params?: object }[];
	};
	descriptors: Record<
		string,
		{
			options: {
				title?: string;
				tabBarLabel?: unknown;
				tabBarAccessibilityLabel?: string;
			};
		}
	>;
	emitter: {
		emit: (event: {
			type: string;
			target?: string;
			canPreventDefault?: boolean;
		}) => { defaultPrevented: boolean };
	};
	navigateToTab: (routeKey: string) => void;
	insets: EdgeInsets;
};

function withAlpha(hex: string, alpha: number): string {
	if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
	const r = Number.parseInt(hex.slice(1, 3), 16);
	const g = Number.parseInt(hex.slice(3, 5), 16);
	const b = Number.parseInt(hex.slice(5, 7), 16);
	return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

/**
 * Floating pill tab bar tuned to web `.shell-nav-tabbar`:
 * side 10 / float gap under pill / 3px inset / 58px segments / active fills the cell.
 */
export function FloatingTabBar({
	state,
	descriptors,
	emitter,
	navigateToTab,
	insets
}: FloatingTabBarProps) {
	const colors = useAppColors();
	const { mode } = useAppTheme();
	const light = mode === 'light';
	const styles = useMemo(() => makeStyles(colors, light), [colors, light]);
	const bottomPad = insets.bottom + TABBAR_FLOAT_GAP;

	return (
		<View pointerEvents="box-none" style={[styles.host, { paddingBottom: bottomPad }]}>
			<View style={styles.inner}>
				{Platform.OS === 'ios' ? (
					<BlurView
						pointerEvents="none"
						intensity={20}
						tint={light ? 'light' : 'dark'}
						style={StyleSheet.absoluteFill}
					/>
				) : null}
				<View style={styles.grid} accessibilityRole="tablist">
					{state.routes.map((route, index) => {
						const focused = state.index === index;
						const { options } = descriptors[route.key];
						const label =
							typeof options.tabBarLabel === 'string'
								? options.tabBarLabel
								: typeof options.title === 'string'
									? options.title
									: route.name;
						const Icon = ROUTE_ICONS[route.name as RouteName] ?? House;
						const onPress = () => {
							const event = emitter.emit({
								type: 'tabPress',
								target: route.key,
								canPreventDefault: true
							});
							if (!focused && !event.defaultPrevented) {
								navigateToTab(route.key);
							}
						};
						const onLongPress = () => {
							emitter.emit({ type: 'tabLongPress', target: route.key });
						};
						const end =
							index === 0 ? 'first' : index === state.routes.length - 1 ? 'last' : 'mid';

						return (
							<Pressable
								key={route.key}
								accessibilityRole="tab"
								accessibilityState={focused ? { selected: true } : {}}
								accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
								onPress={onPress}
								onLongPress={onLongPress}
								style={({ pressed }) => [
									styles.tab,
									end === 'first' && styles.tabFirst,
									end === 'last' && styles.tabLast,
									focused && styles.tabActive,
									pressed && styles.tabPressed
								]}
							>
								<View style={styles.tabInner}>
									<Icon
										color={focused ? colors.accentText : colors.muted}
										size={ICON_TAB}
										weight={focused ? 'bold' : 'regular'}
									/>
									<Text
										style={[styles.label, focused && styles.labelActive]}
										numberOfLines={1}
									>
										{label}
									</Text>
								</View>
							</Pressable>
						);
					})}
				</View>
			</View>
		</View>
	);
}

function makeStyles(colors: ColorPalette, light: boolean) {
	return StyleSheet.create({
		host: {
			position: 'absolute',
			left: 0,
			right: 0,
			bottom: 0,
			paddingHorizontal: SIDE_PAD,
			alignItems: 'center',
			backgroundColor: 'transparent'
		},
		inner: {
			width: '100%',
			maxWidth: INNER_MAX,
			padding: TABBAR_INSET,
			borderRadius: radius.xl,
			borderWidth: 1,
			borderColor: colors.borderGlass,
			backgroundColor: withAlpha(colors.panel, light ? 0.74 : 0.7),
			overflow: 'hidden',
			...Platform.select({
				ios: {
					shadowColor: '#000',
					shadowOpacity: light ? 0.12 : 0.35,
					shadowRadius: light ? 14 : 18,
					shadowOffset: { width: 0, height: light ? 4 : 8 }
				},
				android: { elevation: light ? 6 : 12 },
				default: {}
			})
		},
		grid: {
			flexDirection: 'row',
			alignItems: 'stretch',
			height: TABBAR_INNER_H,
			gap: TABBAR_INSET
		},
		tab: {
			flex: 1,
			minWidth: 0,
			borderRadius: SEGMENT_R,
			overflow: 'hidden'
		},
		tabFirst: {
			borderTopLeftRadius: radius.xl - 1 - TABBAR_INSET,
			borderBottomLeftRadius: radius.xl - 1 - TABBAR_INSET
		},
		tabLast: {
			borderTopRightRadius: radius.xl - 1 - TABBAR_INSET,
			borderBottomRightRadius: radius.xl - 1 - TABBAR_INSET
		},
		tabActive: {
			backgroundColor: colors.accentDim
		},
		tabPressed: {
			opacity: 0.92,
			transform: [{ scale: 0.98 }]
		},
		tabInner: {
			flex: 1,
			alignItems: 'center',
			justifyContent: 'center',
			gap: TABBAR_INSET,
			paddingHorizontal: 4,
			paddingVertical: TABBAR_INSET
		},
		label: {
			fontSize: 11,
			lineHeight: 13,
			fontWeight: '500',
			fontFamily: fontFamily.medium,
			letterSpacing: 0.1,
			color: colors.muted
		},
		labelActive: {
			fontWeight: '600',
			fontFamily: fontFamily.semibold,
			color: colors.accentText
		}
	});
}
