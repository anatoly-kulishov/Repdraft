import { useLocalSearchParams, useRouter } from 'expo-router';
import {
	CaretLeft,
	CaretRight
} from 'phosphor-react-native';
import { useMemo } from 'react';
import {
	Pressable,
	ScrollView,
	StyleSheet,
	Text,
	View
} from 'react-native';
import { resolveArticleExercises } from '@repdraft/domain/articles';
import { exerciseName } from '@repdraft/domain/exerciseName';
import { loadArticles } from '../../src/articles/loadArticles';
import { ArticleBody } from '../../src/articles/ArticleBody';
import { CatalogThumb } from '../../src/components/CatalogThumb';
import { loadExerciseIndex } from '../../src/catalog/loadIndex';
import { useBottomChromePad } from '../../src/layout/safe';
import { useLocale } from '../../src/state/locale';
import { useAppColors } from '../../src/state/theme';
import { fontFamily, radius, space, touchMin, type ColorPalette } from '../../src/theme';

export default function ArticleDetailScreen() {
	const { slug } = useLocalSearchParams<{ slug: string }>();
	const router = useRouter();
	const { locale, tt } = useLocale();
	const colors = useAppColors();
	const styles = useMemo(() => makeStyles(colors), [colors]);
	const bottomPad = useBottomChromePad(space.lg);

	const article = useMemo(() => {
		const all = loadArticles();
		return all.find((a) => a.slug === slug && a.locale === locale) ?? all.find((a) => a.slug === slug);
	}, [slug, locale]);

	const relatedExercises = useMemo(() => {
		if (!article?.exerciseIds.length) return [];
		const byId = new Map(loadExerciseIndex().map((item) => [item.id, item] as const));
		return resolveArticleExercises(article, byId);
	}, [article]);

	if (!article) {
		return (
			<View style={styles.center}>
				<Text style={styles.title}>{tt('articles.emptyTitle')}</Text>
				<Text style={styles.muted}>{tt('articles.emptyDesc')}</Text>
			</View>
		);
	}

	return (
		<ScrollView contentContainerStyle={[styles.root, { paddingBottom: bottomPad }]}>
			<Pressable
				style={({ pressed }) => [styles.back, pressed && styles.pressed]}
				onPress={() => router.back()}
				accessibilityRole="button"
			>
				<CaretLeft size={20} color={colors.text} weight="bold" />
				<Text style={styles.backLabel}>{tt('articles.backHub')}</Text>
			</Pressable>
			<View style={styles.hero}>
				{relatedExercises[0] ? (
					<CatalogThumb imagePath={relatedExercises[0].image} size={52} />
				) : null}
				<View style={styles.heroText}>
					<Text style={styles.title}>{article.title}</Text>
					<Text style={styles.excerpt}>{article.excerpt}</Text>
				</View>
			</View>
			<View style={styles.card}>
				<ArticleBody markdown={article.bodyMd} />
			</View>
			{relatedExercises.length > 0 ? (
				<View style={styles.related}>
					<Text style={styles.relatedTitle}>{tt('articles.relatedExercisesTitle')}</Text>
					{relatedExercises.map((ex) => (
						<Pressable
							key={ex.id}
							style={({ pressed }) => [styles.relatedRow, pressed && styles.pressed]}
							onPress={() => router.push(`/exercise/${ex.id}`)}
							accessibilityRole="button"
							accessibilityLabel={exerciseName(ex, locale)}
						>
							<CatalogThumb imagePath={ex.image} size={48} />
							<Text style={styles.relatedName} numberOfLines={2}>
								{exerciseName(ex, locale)}
							</Text>
							<CaretRight size={18} color={colors.muted} weight="bold" />
						</Pressable>
					))}
				</View>
			) : null}
		</ScrollView>
	);
}

function makeStyles(colors: ColorPalette) {
	return StyleSheet.create({
		root: {
			padding: space.lg,
			gap: space.md,
			backgroundColor: colors.bg
		},
		center: {
			flex: 1,
			alignItems: 'center',
			justifyContent: 'center',
			backgroundColor: colors.bg,
			padding: space.lg
		},
		back: {
			flexDirection: 'row',
			alignItems: 'center',
			minHeight: touchMin,
			gap: space.xs
		},
		pressed: { opacity: 0.85 },
		backLabel: {
			color: colors.text,
			fontSize: 16,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		hero: {
			flexDirection: 'row',
			alignItems: 'flex-start',
			gap: space.md
		},
		heroText: {
			flex: 1,
			minWidth: 0,
			gap: space.sm
		},
		title: {
			color: colors.text,
			fontSize: 24,
			fontWeight: '800',
			fontFamily: fontFamily.extrabold
		},
		excerpt: {
			color: colors.muted,
			fontSize: 15,
			lineHeight: 22,
			fontFamily: fontFamily.regular
		},
		card: {
			backgroundColor: colors.panel,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			padding: space.md
		},
		related: {
			gap: space.sm
		},
		relatedTitle: {
			color: colors.text,
			fontSize: 17,
			fontWeight: '700',
			fontFamily: fontFamily.bold
		},
		relatedRow: {
			flexDirection: 'row',
			alignItems: 'center',
			gap: space.md,
			minHeight: touchMin,
			paddingVertical: space.sm,
			paddingHorizontal: space.md,
			borderRadius: radius.md,
			borderWidth: 1,
			borderColor: colors.border,
			backgroundColor: colors.panel
		},
		relatedName: {
			flex: 1,
			color: colors.text,
			fontSize: 15,
			fontWeight: '600',
			fontFamily: fontFamily.semibold
		},
		muted: {
			color: colors.muted,
			fontSize: 15,
			textAlign: 'center',
			fontFamily: fontFamily.regular
		}
	});
}
