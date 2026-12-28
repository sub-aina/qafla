import { Tabs } from 'expo-router';
import { color, font } from '../../theme';

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: color.page },
        headerTintColor: color.ink,
        headerTitleStyle: { fontFamily: font.medium },
        headerShadowVisible: false,
        sceneStyle: { backgroundColor: color.page },
        tabBarHideOnKeyboard: true,
        tabBarActiveTintColor: color.ink,
        tabBarInactiveTintColor: color.muted,
        tabBarStyle: { backgroundColor: color.paper, borderTopColor: color.line, minHeight: 56 },
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 14 },
        tabBarIcon: () => null,
        tabBarIconStyle: { display: 'none' },
        tabBarItemStyle: { justifyContent: 'center' },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Explore' }} />
      <Tabs.Screen name="bookings" options={{ title: 'Bookings', headerTitle: 'My bookings' }} />
      <Tabs.Screen name="organize" options={{ title: 'Organize' }} />
      <Tabs.Screen name="profile" options={{ title: 'Profile' }} />
    </Tabs>
  );
}
