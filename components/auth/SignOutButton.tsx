import * as Linking from "expo-linking";
import { Text, TouchableOpacity } from "react-native";

import { useSignOut } from "@/hooks/useSignOut";

export const SignOutButton = () => {
  const signOutAndCleanUp = useSignOut();
  const handleSignOut = async () => {
    if (await signOutAndCleanUp()) {
      Linking.openURL(Linking.createURL("/"));
    }
  };
  return (
    <TouchableOpacity onPress={handleSignOut}>
      <Text>Sign out</Text>
    </TouchableOpacity>
  );
};
