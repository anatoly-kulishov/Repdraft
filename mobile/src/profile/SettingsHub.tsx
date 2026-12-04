import { useCallback, useMemo, useState } from 'react';
import { View } from 'react-native';
import * as WebBrowser from 'expo-web-browser';
import { useFocusEffect, useRouter } from 'expo-router';
import {
	ChartBar,
	CloudArrowDown,
	CrownSimple,
	House,
	Translate,
	ChatCircleDots,
	Shield,
	DeviceMobile,
	User as UserRound,
	Users
} from 'phosphor-react-native';
import type { AthleteProfile } from '@repdraft/domain/athleteProfile';
import { webOrigin } from '../catalog/mediaUrl';
import { getAthleteProfile } from '../state/prefs';
import { useLocale } from '../state/locale';
import { useAppTheme } from '../state/theme';
import { space } from '../theme';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';

type Props = {
	signedIn: boolean;
	showPro?: boolean;
	showCoach?: boolean;
	showWorkout?: boolean;
	/** "Мой тренер": coach name/count + invite/disconnect sheet owned by the profile screen. */
	coachValue?: string;
	onCoach?: () => void;
};

export function SettingsHub({
	signedIn,
	showPro = true,
	showCoach = false,
	showWorkout = true,
	coachValue,
	onCoach
}: Props) {
	const router = useRouter();
	const { locale, tt } = useLocale();
	const { mode } = useAppTheme();
	const [athlete, setAthlete] = useState<AthleteProfile | null>(null);

	useFocusEffect(
		useCallback(() => {
			void getAthleteProfile().then(setAthlete);
		}, [])
	);

	const placeValue = useMemo(
		() => tt(athlete?.trainingPlace === 'home' ? 'place.home' : 'place.gym'),
		[athlete?.trainingPlace, tt]
	);
	const interfaceValue = useMemo(
		() =>
			[
				locale === 'ru' ? 'RU' : 'EN',
				tt(mode === 'light' ? 'settings.themeLight' : 'settings.themeDark')
			].join(', '),
		[locale, mode, tt]
	);

	return (
		<View style={{ gap: space.md }}>
			<SettingsGroup label={tt('settings.group.account')}>
				{showPro && signedIn ? (
					<SettingsRow
						icon={CrownSimple}
						label={tt('billing.title')}
						onPress={() => router.push('/settings/pro')}
					/>
				) : null}
				<SettingsRow
					icon={House}
					label={tt('settings.trainingProfileTitle')}
					value={placeValue}
					onPress={() => router.push('/settings/training')}
				/>
				{showCoach && signedIn ? (
					<SettingsRow
						icon={Users}
						label={tt('profile.clients')}
						onPress={() => router.push('/settings/coach')}
					/>
				) : null}
				{showCoach && signedIn && onCoach ? (
					<SettingsRow
						icon={UserRound}
						label={tt('profile.myCoach')}
						value={coachValue}
						onPress={onCoach}
					/>
				) : null}
				{signedIn ? (
					<SettingsRow
						icon={Shield}
						label={tt('settings.accountTitle')}
						onPress={() => router.push('/settings/account')}
					/>
				) : null}
			</SettingsGroup>

			<SettingsGroup label={tt('settings.group.preferences')}>
				{showWorkout ? (
					<SettingsRow
						icon={DeviceMobile}
						label={tt('settings.sessionTitle')}
						onPress={() => router.push('/settings/workout')}
					/>
				) : null}
				<SettingsRow
					icon={Translate}
					label={tt('settings.interfaceTitle')}
					value={interfaceValue}
					onPress={() => router.push('/settings/interface')}
				/>
				<SettingsRow
					icon={ChartBar}
					label={tt('progress.sectionTitle')}
					onPress={() => router.push('/settings/progress')}
				/>
			</SettingsGroup>

			<SettingsGroup label={tt('settings.group.support')}>
				<SettingsRow
					icon={ChatCircleDots}
					label={tt('feedback.title')}
					// Feedback is a web form (SMTP + spam guard live on the server).
					onPress={() => void WebBrowser.openBrowserAsync(`${webOrigin()}/feedback`)}
				/>
				<SettingsRow
					icon={CloudArrowDown}
					label={tt('settings.exportTitle')}
					onPress={() => router.push('/settings/data')}
				/>
			</SettingsGroup>
		</View>
	);
}
