import { useRouter } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { labelBodyPart, labelEquipment } from '@repdraft/domain/labels.ru';
import { techniquePreviewStepsForLocale } from '@repdraft/domain/techniquePreview';
import {
	fetchExerciseDetail,
	type ExerciseDetailPayload
} from '../catalog/fetchExerciseDetail';
import { useLocale } from '../state/locale';
import { useAppColors } from '../state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../theme';
import { BottomSheet } from './BottomSheet';
import { CatalogThumb } from './CatalogThumb';
import { PrimaryButton } from './PrimaryButton';

type Props = {
	exerciseId: string | null;
	onClose: () => void;
};

export function TechniqueSheet({ exerciseId, onClose }: Props) {
	const router = useRouter();
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const [detail, setDetail] = useState<ExerciseDetailPayload | null>(null);
	const [loading, setLoading] = useState(false);

	useEffect(() => {
		if (!exerciseId) {
			setDetail(null);
			setLoading(false);
			return;
		}
		let cancelled = false;
		setLoading(true);
		setDetail(null);
		void fetchExerciseDetail(exerciseId).then((row) => {
			if (!cancelled) {
				setDetail(row);
				setLoading(false);
			}
		});
		return () => {
			cancelled = true;
		};
	}, [exerciseId]);

	const open = Boolean(exerciseId);
	const steps = techniquePreviewStepsForLocale(detail, locale);
	const title =
		locale === 'ru' && detail?.name_ru?.trim()
			? detail.name_ru.trim()
			: (detail?.name ?? tt('exercise.techniqueTitle'));

	function openCard() {
		if (!exerciseId) return;
		onClose();
		router.push(`/exercise/${exerciseId}`);
	}

	return (
		<BottomSheet
			open={open}
			onDismiss={onClose}
			label={title}
			actions={
				<>
					{exerciseId ? (
						<PrimaryButton label={tt('exercise.openCard')} onPress={openCard} />
					) : null}
					<PrimaryButton
						label={tt('common.close')}
						onPress={onClose}
						variant={exerciseId ? 'ghost' : 'primary'}
					/>
				</>
			}
		>
			<Text style={styles.title} numberOfLines={2}>
				{title}
			</Text>
			{detail ? (
				<Text style={styles.meta} numberOfLines={2}>
					{labelBodyPart(detail.body_part, locale)} · {labelEquipment(detail.equipment, locale)}
				</Text>
			) : null}
			<ScrollView
				style={styles.scroll}
				contentContainerStyle={styles.body}
				keyboardShouldPersistTaps="handled"
			>
				<CatalogThumb imagePath={detail?.image} bannerHeight={180} rounded={radius.md} />
				{loading && steps.length === 0 ? (
					<Text style={styles.meta} accessibilityLiveRegion="polite">
						{tt('auth.wait')}
					</Text>
				) : null}
				{!loading && steps.length === 0 ? (
					<Text style={styles.meta}>{tt('exercise.noSteps')}</Text>
				) : null}
				{steps.map((step, i) => (
					<View key={i} style={styles.stepRow}>
						<Text style={styles.stepN} accessibilityElementsHidden>
							{i + 1}.
						</Text>
						<Text style={styles.step}>{step}</Text>
					</View>
				))}
			</ScrollView>
		</BottomSheet>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		title: { color: colors.text, fontSize: 20, fontWeight: '800', fontFamily: fontFamily.extrabold },
		meta: { color: colors.muted, fontSize: 13, fontFamily: fontFamily.regular },
		scroll: { flexGrow: 0 },
		body: {
			gap: space.md,
			paddingBottom: space.sm,
			paddingHorizontal: 0
		},
		stepRow: {
			flexDirection: 'row',
			alignItems: 'flex-start',
			gap: space.sm,
			minHeight: touchMin / 2
		},
		stepN: {
			color: colors.muted,
			fontSize: 15,
			lineHeight: 22,
			minWidth: 22,
			fontVariant: ['tabular-nums'],
			fontFamily: fontFamily.semibold
		},
		step: {
			flex: 1,
			color: colors.text,
			fontSize: 15,
			lineHeight: 22,
			fontFamily: fontFamily.regular
		}
	});
}
