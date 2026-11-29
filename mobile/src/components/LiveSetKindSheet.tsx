import { Trash2 } from 'lucide-react-native';
import { useMemo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { loggedSetKind, setKindMessageKey } from '@repdraft/domain/session';
import type { LoggedSet, SetKind } from '@repdraft/domain/types';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../theme';
import { BottomSheet } from './BottomSheet';

const SET_KINDS: SetKind[] = ['work', 'warmup', 'drop', 'failure'];

type Props = {
	open: boolean;
	setIndex: number;
	set: LoggedSet | null;
	canRemove: boolean;
	onSelectKind: (kind: SetKind) => void;
	onRemove: () => void;
	onDismiss: () => void;
};

/** Twin of web LiveSetPanel set-kind BottomSheet: pick type, optional remove. */
export function LiveSetKindSheet({
	open,
	setIndex,
	set,
	canRemove,
	onSelectKind,
	onRemove,
	onDismiss
}: Props) {
	const { tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const selected = set ? loggedSetKind(set) : 'work';
	const title = tt('live.setActionsTitle', { n: setIndex + 1 });

	return (
		<BottomSheet open={open} raised onDismiss={onDismiss} label={title}>
			<Text style={styles.title}>{title}</Text>
			<Text style={styles.label}>{tt('live.setKindLabel')}</Text>
			<View
				accessibilityRole="radiogroup"
				accessibilityLabel={tt('live.setKindLabel')}
				style={styles.grid}
			>
				{SET_KINDS.map((kind) => {
					const on = kind === selected;
					return (
						<Pressable
							key={kind}
							accessibilityRole="radio"
							accessibilityState={{ selected: on }}
							onPress={() => {
								onSelectKind(kind);
								onDismiss();
							}}
							style={[styles.cell, on && styles.cellOn]}
						>
							<Text style={[styles.cellText, on && styles.cellTextOn]} numberOfLines={1}>
								{tt(setKindMessageKey(kind))}
							</Text>
						</Pressable>
					);
				})}
			</View>
			{canRemove ? (
				<>
					<View style={styles.sep} />
					<Pressable
						accessibilityRole="button"
						accessibilityLabel={tt('live.removeSet')}
						onPress={() => {
							onDismiss();
							onRemove();
						}}
						style={styles.danger}
					>
						<Text style={styles.dangerText}>{tt('live.removeSet')}</Text>
						<Trash2 size={18} color={colors.danger} strokeWidth={2.25} />
					</Pressable>
				</>
			) : null}
		</BottomSheet>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		title: {
			color: colors.text,
			fontSize: 20,
			fontWeight: '800',
			fontFamily: fontFamily.extrabold
		},
		label: {
			color: colors.muted,
			fontSize: 13,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		grid: {
			flexDirection: 'row',
			flexWrap: 'wrap',
			gap: space.sm
		},
		cell: {
			minHeight: touchMin,
			flexGrow: 1,
			flexBasis: '46%',
			paddingHorizontal: space.md,
			alignItems: 'center',
			justifyContent: 'center',
			borderRadius: radius.control,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.bg
		},
		cellOn: {
			borderColor: colors.accentFill,
			backgroundColor: colors.accentFill
		},
		cellText: {
			color: colors.text,
			fontSize: 15,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		cellTextOn: {
			color: colors.accentInk
		},
		sep: {
			height: StyleSheet.hairlineWidth,
			backgroundColor: colors.border
		},
		danger: {
			minHeight: touchMin,
			flexDirection: 'row',
			alignItems: 'center',
			justifyContent: 'space-between',
			gap: space.sm
		},
		dangerText: {
			color: colors.danger,
			fontSize: 16,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		}
	});
}
