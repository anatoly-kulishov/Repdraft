import { Tabs } from 'expo-router';
import { FloatingTabBar } from '../../src/nav/FloatingTabBar';
import { useLocale } from '../../src/state/locale';
import { useAppColors } from '../../src/state/theme';
import { fontFamily } from '../../src/theme';

export default function TabsLayout() {
	const { tt } = useLocale();
	const colors = useAppColors();

	return (
		<Tabs
			tabBar={(props) => <FloatingTabBar {...(props as Parameters<typeof FloatingTabBar>[0])} />}
			screenOptions={{
				headerStyle: { backgroundColor: colors.bg },
				headerTintColor: colors.text,
				headerTitleStyle: { fontWeight: '700', fontFamily: fontFamily.bold },
				headerShadowVisible: false,
				sceneStyle: { backgroundColor: colors.bg }
			}}
		>
			<Tabs.Screen
				name="index"
				options={{
					title: 'Repdraft',
					tabBarLabel: tt('tab.home')
				}}
			/>
			<Tabs.Screen
				name="workouts"
				options={{
					title: tt('nav.workouts'),
					tabBarLabel: tt('nav.workouts')
				}}
			/>
			<Tabs.Screen
				name="exercises"
				options={{
					title: tt('tab.exercises'),
					tabBarLabel: tt('tab.exercises')
				}}
			/>
			<Tabs.Screen
				name="profile"
				options={{
					title: tt('tab.profile'),
					tabBarLabel: tt('tab.profile')
				}}
			/>
		</Tabs>
	);
}
