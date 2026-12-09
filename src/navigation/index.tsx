import React, { useEffect } from 'react';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { colors } from '../theme';
import { CallsScreen } from '../screens/calls/list';
import { CallDetailScreen } from '../screens/calls/detail';
import { AppointmentsScreen } from '../screens/appointments/list';
import { AppointmentDetailScreen } from '../screens/appointments/detail';
import { AvailabilityScreen } from '../screens/appointments/availability';
import { PipelineScreen } from '../screens/pipeline/board';
import { DealDetailScreen } from '../screens/pipeline/detail';
import { ContactsListScreen } from '../screens/contacts/list';
import { ContactDetailScreen } from '../screens/contacts/detail';
import { ContactFormScreen } from '../screens/contacts/form';
import { SettingsScreen } from '../screens/settings';
import { BillingScreen } from '../screens/billing';
import { GuestFlow, SplashScreen } from '../screens/auth';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { isBillingBlocked, useBillingBlocked } from '../auth/billingGate';

export type RootStackParamList = {
  Tabs: undefined;
  ContactDetail: { id: number };
  ContactForm: { id?: number };
  DealDetail: { id: number };
  AppointmentDetail: { id: number };
  CallDetail: { id: number };
  Availability: undefined;
  Billing: undefined;
};
export type TabParamList = {
  Contacts: undefined;
  Pipeline: undefined;
  Appointments: undefined;
  Calls: undefined;
  Settings: undefined;
};

const navRef = createNavigationContainerRef<RootStackParamList>();

const Tab = createBottomTabNavigator<TabParamList>();
const Stack = createNativeStackNavigator<RootStackParamList>();

export const TAB_TITLES = ['Liên hệ', 'Pipeline', 'Lịch hẹn', 'Cuộc gọi', 'Cài đặt'] as const;

const header = {
  headerStyle: { backgroundColor: colors.navy },
  headerTintColor: colors.textOnNavy,
  headerTitleStyle: { fontWeight: '600' as const },
};

function Tabs() {
  return (
    <Tab.Navigator
      screenOptions={{
        ...header,
        tabBarActiveTintColor: colors.bronze,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarStyle: { backgroundColor: colors.card },
      }}
    >
      <Tab.Screen name="Contacts" component={ContactsListScreen} options={{ title: 'Liên hệ' }} />
      <Tab.Screen name="Pipeline" component={PipelineScreen} options={{ title: 'Pipeline' }} />
      <Tab.Screen name="Appointments" component={AppointmentsScreen} options={{ title: 'Lịch hẹn' }} />
      <Tab.Screen name="Calls" component={CallsScreen} options={{ title: 'Cuộc gọi' }} />
      <Tab.Screen name="Settings" component={SettingsScreen} options={{ title: 'Cài đặt' }} />
    </Tab.Navigator>
  );
}

/** M7: gói hết hạn/hủy → đưa tới màn Thanh toán (không đăng xuất, không xóa token). */
function goBillingIfBlocked() {
  if (isBillingBlocked() && navRef.isReady() && navRef.getCurrentRoute()?.name !== 'Billing') navRef.navigate('Billing');
}

function Gate() {
  const { state } = useAuth();
  const blocked = useBillingBlocked();
  useEffect(() => {
    if (blocked) goBillingIfBlocked();
  }, [blocked]);
  if (state === 'checking') return <SplashScreen />;
  if (state === 'guest') return <GuestFlow />;
  return (
    <NavigationContainer ref={navRef} onReady={goBillingIfBlocked}>
      <Stack.Navigator screenOptions={{ headerShown: false }} initialRouteName={blocked ? 'Billing' : 'Tabs'}>
        <Stack.Screen name="Tabs" component={Tabs} />
        <Stack.Screen name="ContactDetail" component={ContactDetailScreen} options={{ ...header, headerShown: true, title: 'Chi tiết liên hệ', headerBackTitle: 'Liên hệ' }} />
        <Stack.Screen name="ContactForm" component={ContactFormScreen} options={{ ...header, headerShown: true, title: 'Liên hệ', headerBackTitle: 'Quay lại' }} />
        <Stack.Screen name="DealDetail" component={DealDetailScreen} options={{ ...header, headerShown: true, title: 'Chi tiết deal', headerBackTitle: 'Pipeline' }} />
        <Stack.Screen name="AppointmentDetail" component={AppointmentDetailScreen} options={{ ...header, headerShown: true, title: 'Chi tiết lịch hẹn', headerBackTitle: 'Lịch hẹn' }} />
        <Stack.Screen name="CallDetail" component={CallDetailScreen} options={{ ...header, headerShown: true, title: 'Chi tiết cuộc gọi', headerBackTitle: 'Cuộc gọi' }} />
        <Stack.Screen name="Billing" component={BillingScreen} options={{ ...header, headerShown: true, title: 'Thanh toán', headerBackTitle: 'Cài đặt', headerBackVisible: !blocked, gestureEnabled: !blocked }} />
        <Stack.Screen name="Availability" component={AvailabilityScreen} options={{ ...header, headerShown: true, title: 'Lịch trống', headerBackTitle: 'Lịch hẹn' }} />
      </Stack.Navigator>
    </NavigationContainer>
  );
}

export function RootNavigator() {
  return (
    <AuthProvider>
      <Gate />
    </AuthProvider>
  );
}
