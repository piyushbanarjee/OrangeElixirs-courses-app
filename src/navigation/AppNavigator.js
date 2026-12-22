import React from "react";
import { DefaultTheme, NavigationContainer} from "@react-navigation/native"
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs'
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {Ionicons} from '@expo/vector-icons'
import { onAuthStateChanged } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { auth, db } from '../config/firebase';


import SplashScreen from '../screens/SplashScreen';
import SignUpScreen from '../screens/SignUpScreen';
import ChooseNameScreen from '../screens/ChooseNameScreen';
import HomeScreen from '../screens/HomeScreen';
import ReviewerSignInScreen from '../screens/ReviewerSignInScreen';
import ForumComposerScreen from '../screens/ForumComposerScreen';
import ForumScreen from '../screens/ForumScreen';
import CoursesScreen from '../screens/CoursesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import SettingsScreen, { AccountSettingsScreen } from '../screens/SettingsScreen';
import BlockedUsersScreen from '../screens/BlockedUsersScreen';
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

function MainTabs(){
    const [unreadCount, setUnreadCount] = React.useState(0);
    React.useEffect(() => {
        let stopSnapshot = null;
        const stopAuth = onAuthStateChanged(auth, user => {
            if (stopSnapshot) { stopSnapshot(); stopSnapshot = null; }
            if (!user) { setUnreadCount(0); return; }
            const q = query(collection(db, 'users', user.uid, 'notifications'), orderBy('createdAt', 'desc'), limit(50));
            stopSnapshot = onSnapshot(q, snap => {
                setUnreadCount(snap.docs.filter(d => d.data()?.read !== true).length);
            }, () => setUnreadCount(0));
        });
        return () => { stopAuth(); if (stopSnapshot) stopSnapshot(); };
    }, []);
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
                    Forum: focused ? 'chatbubbles': 'chatbubbles-outline',
                    Courses: focused ? 'book' : 'book-outline',
                    Profile: focused ? 'person': 'person-outline',
                };
                return <Ionicons name= {icons[route.name]} size ={size} color = {color}/>
            },
        })}
        >
            <Tab.Screen name = "Home" component = {HomeScreen} options={{ tabBarBadge: unreadCount > 0 ? (unreadCount > 99 ? '99+' : unreadCount) : undefined }}/>
            <Tab.Screen name = "Forum" component={ForumScreen}/> 
            <Tab.Screen name = "Courses" component={CoursesScreen} options={{ title: 'Course' }}/>
            <Tab.Screen name = "Profile" component={ProfileScreen}/> 
        </Tab.Navigator>
    );
}

const ProtectedMain = protectScreen(MainTabs);
const ProtectedSettings = protectScreen(SettingsScreen);
const ProtectedBlockedUsers = protectScreen(BlockedUsersScreen);
const ProtectedAccount = protectScreen(AccountSettingsScreen);
const ProtectedComposer = protectScreen(ForumComposerScreen);
const ProtectedPdf = protectScreen(PdfViewerScreen);
const ProtectedNotifications = protectScreen(NotificationsScreen);
const ProtectedDetails = protectScreen(CourseDetailsScreen);
const ProtectedPurchases = protectScreen(PurchaseHistoryScreen);

export default function AppNavigator(){
    return(
        <NavigationContainer theme={navigationTheme}>
            <Stack.Navigator screenOptions={{headerShown:false}}>
                <Stack.Screen name= "Splash" component={SplashScreen}/>
                <Stack.Screen name= "SignUp" component={SignUpScreen}/>
                <Stack.Screen name="ChooseName" component={ChooseNameScreen}/>
                <Stack.Screen name="ReviewerSignIn" component={ReviewerSignInScreen}
                    options={{ headerShown: true, title: 'Sign-in help' }}/>
                <Stack.Screen name="ForumComposer" component={ProtectedComposer}
                    options={{ headerShown: true, title: 'New forum post' }}/>
                <Stack.Screen name= "Main" component={ProtectedMain}/>
                <Stack.Screen name="PinSetup" component={PinSetupScreen} />
                <Stack.Screen name="PinLogin" component={PinLoginScreen} options={{ gestureEnabled: false }} />
                <Stack.Screen name="Settings" component={ProtectedSettings} options={{ headerShown: true, title: 'Settings' }}/>
                <Stack.Screen name="BlockedUsers" component={ProtectedBlockedUsers} options={{ headerShown: true, title: 'Blocked users' }}/>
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
                        title: route.params?.title || 'Notes',
                        headerTintColor: colors.primary,
                        headerTitleStyle: { fontWeight: 'bold' }
                    })} 
                />
            </Stack.Navigator>
        </NavigationContainer>
    );

}
