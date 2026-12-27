import React from "react";
import { Linking } from 'react-native';
import { DefaultTheme, NavigationContainer, createNavigationContainerRef } from "@react-navigation/native"
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {Ionicons} from '@expo/vector-icons'
import { onAuthStateChanged } from 'firebase/auth';
import { auth } from '../config/firebase';
import { parseAppDeepLink } from '../domain/deepLinks.mjs';
import { isSessionUnlocked, setPendingNavigation } from '../security/session';
import { useContentBundle } from '../hooks/useContentBundle';
import { studentApi } from '../services/studentApi';
import LegalConsentScreen from '../screens/LegalConsentScreen';


import SplashScreen from '../screens/SplashScreen';
import AgeGateScreen from '../screens/AgeGateScreen';
import SignUpScreen from '../screens/SignUpScreen';
import ChooseNameScreen from '../screens/ChooseNameScreen';
import HomeScreen from '../screens/HomeScreen';
import ReviewerSignInScreen from '../screens/ReviewerSignInScreen';
import CoursesScreen from '../screens/CoursesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen, { AccountSettingsScreen } from '../screens/SettingsScreen';
import LegalScreen from '../screens/LegalScreen';
import PinSetupScreen from '../screens/PinSetupScreen';
import PinLoginScreen from '../screens/PinLoginScreen';
import PdfViewerScreen from '../screens/PdfViewerScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import CourseDetailsScreen from '../screens/CourseDetailsScreen';
import PurchaseHistoryScreen from '../screens/PurchaseHistoryScreen';
import {colors} from '../theme/colors';
import { protectScreen } from './ProtectedScreen';


const Stack = createNativeStackNavigator();
const Tab = createBottomTabNavigator();
const navigationTheme = {
    ...DefaultTheme,
    colors: { ...DefaultTheme.colors, background: colors.background, card: colors.background, text: colors.textDark },
};

function MainTabs({ navigation, route }){
    const [pendingConsents, setPendingConsents] = React.useState([]);
    const [signedIn, setSignedIn] = React.useState(() => Boolean(auth.currentUser));
    const { unreadAnnouncements } = useContentBundle();

    React.useEffect(() => {
        const stopAuth = onAuthStateChanged(auth, user => {
            setSignedIn(Boolean(user));
            if (!user) { setPendingConsents([]); return; }
            studentApi('/legal/status')
                .then(res => setPendingConsents((res?.items || []).filter(i => i.needsAcceptance)))
                .catch(() => {});
        });
        return () => stopAuth();
    }, []);

    if (signedIn && pendingConsents.length > 0) {
        return (
            <LegalConsentScreen
                items={pendingConsents}
                onAccepted={() => setPendingConsents([])}
                onDecline={() => navigation.reset({ index: 0, routes: [{ name: 'Main' }] })}
            />
        );
    }

    const totalUnread = unreadAnnouncements;
    return(
        <Tab.Navigator
        screenOptions={({route}) => ({
            headerShown:false,
            tabBarActiveTintColor:colors.primary,
            tabBarInactiveTintColor: colors.textMuted,
            tabBarStyle:{
                backgroundColor:colors.background,
                borderTopColor:colors.peach,
            },
            tabBarIcon:({focused, color, size}) => {
                const icons = {
                    Home: focused ? 'home': 'home-outline',
                    Course: focused ? 'book' : 'book-outline',
                    Updates: focused ? 'notifications' : 'notifications-outline',
                    Profile: focused ? 'person': 'person-outline',
                };
                return <Ionicons name= {icons[route.name]} size ={size} color = {color}/>
            },
        })}
        >
            <Tab.Screen name = "Home" component = {HomeScreen} initialParams={{ entitlement: route?.params?.entitlement }}/>
            <Tab.Screen name = "Course" component={CoursesScreen}/>
            <Tab.Screen name = "Updates" component={NotificationsScreen} options={{ tabBarBadge: totalUnread > 0 ? (totalUnread > 99 ? '99+' : totalUnread) : undefined }}/>
            {signedIn && <Tab.Screen name = "Profile" component={ProtectedProfile}/>}
        </Tab.Navigator>
    );
}

const ProtectedProfile = protectScreen(ProfileScreen);
const ProtectedSettings = protectScreen(SettingsScreen);
const ProtectedAccount = protectScreen(AccountSettingsScreen);
const ProtectedPdf = protectScreen(PdfViewerScreen);
const ProtectedNotifications = protectScreen(NotificationsScreen);
const ProtectedDetails = protectScreen(CourseDetailsScreen);
const ProtectedPurchases = protectScreen(PurchaseHistoryScreen);

const navigationRef = createNavigationContainerRef();

export default function AppNavigator(){
    React.useEffect(() => {
        const handleIncoming = url => {
            const target = parseAppDeepLink(url);
            if (!target) return;
            if (isSessionUnlocked() && navigationRef.isReady()) {
                navigationRef.navigate(target.name, target.params);
            } else {
                setPendingNavigation(target);
            }
        };
        Linking.getInitialURL().then(url => { if (url) handleIncoming(url); }).catch(() => {});
        const sub = Linking.addEventListener('url', ({ url }) => handleIncoming(url));
        return () => sub.remove();
    }, []);

    return(
        <NavigationContainer ref={navigationRef} theme={navigationTheme}>
            <Stack.Navigator screenOptions={{headerShown:false}}>
                <Stack.Screen name= "Splash" component={SplashScreen}/>
                <Stack.Screen name= "AgeGate" component={AgeGateScreen} options={{ headerShown: true, title: 'Before you continue' }}/>
                <Stack.Screen name= "SignUp" component={SignUpScreen}/>
                <Stack.Screen name="ChooseName" component={ChooseNameScreen}/>
                <Stack.Screen name="ReviewerSignIn" component={ReviewerSignInScreen}
                    options={{ headerShown: true, title: 'Sign-in help' }}/>
                <Stack.Screen name= "Main" component={MainTabs}/>
                <Stack.Screen name="PinSetup" component={PinSetupScreen} />
                <Stack.Screen name="PinLogin" component={PinLoginScreen} options={{ gestureEnabled: false }} />
                <Stack.Screen name="Settings" component={ProtectedSettings} options={{ headerShown: true, title: 'Settings' }}/>
                <Stack.Screen name="Legal" component={LegalScreen} options={{ headerShown: true, title: 'Legal & policies' }}/>
                <Stack.Screen name="AccountSettings" component={ProtectedAccount} options={{ headerShown: true, title: 'Account' }}/>
                <Stack.Screen name="Notifications" component={ProtectedNotifications} options={{ headerShown: true, title: 'Notifications' }} />
                <Stack.Screen name="CourseDetails" component={ProtectedDetails} />
                <Stack.Screen name="PurchaseHistory" component={ProtectedPurchases} options={{ headerShown: true, title: 'My purchases' }} />
                <Stack.Screen 
                    name="PdfViewer" 
                    component={ProtectedPdf}
                    options={({ route }) => ({ 
                        headerShown: true,
                        gestureEnabled: false,
                        title: route.params?.title || 'Notes',
                        headerTintColor: colors.primary,
                        headerTitleStyle: { fontWeight: 'bold' }
                    })} 
                />
            </Stack.Navigator>
        </NavigationContainer>
    );

}
