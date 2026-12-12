import '@expo/metro-runtime';
import React from 'react';
import { registerRootComponent } from 'expo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import App from './App';

function Root() {
  return <SafeAreaProvider><App /></SafeAreaProvider>;
}

registerRootComponent(Root);
