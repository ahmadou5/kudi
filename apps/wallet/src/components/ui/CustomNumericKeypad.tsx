import React from 'react';
import { StyleSheet, Text, View, TouchableOpacity } from 'react-native';
import { Fingerprint, Delete } from 'lucide-react-native';
import { useAppPalette } from '../../lib/theme';
import { Typography } from '../../constants/typography';
import { haptics } from '../../lib/haptics';

export interface CustomNumericKeypadProps {
  onPressDigit: (digit: string) => void;
  onDelete: () => void;
  onBiometricPress?: () => void;
  disabled?: boolean;
}

export const CustomNumericKeypad: React.FC<CustomNumericKeypadProps> = ({
  onPressDigit,
  onDelete,
  onBiometricPress,
  disabled = false
}) => {
  const palette = useAppPalette();

  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    ['BIO', '0', 'DEL']
  ];

  return (
    <View style={styles.container}>
      {rows.map((row, rowIndex) => (
        <View key={rowIndex} style={styles.row}>
          {row.map((item) => {
            if (item === 'BIO') {
              if (!onBiometricPress) return null;
              return (
                <TouchableOpacity
                  key="bio"
                  disabled={disabled}
                  onPress={() => {
                    haptics.tap();
                    onBiometricPress();
                  }}
                  style={[styles.keyButton, { backgroundColor: palette.card, borderColor: palette.border }]}
                  activeOpacity={0.7}
                >
                  <Fingerprint size={26} color={palette.primary} />
                </TouchableOpacity>
              );
            }

            if (item === 'DEL') {
              return (
                <TouchableOpacity
                  key="del"
                  disabled={disabled}
                  onPress={() => {
                    haptics.tap();
                    onDelete();
                  }}
                  style={[styles.keyButton, { backgroundColor: palette.card, borderColor: palette.border }]}
                  activeOpacity={0.7}
                >
                  <Delete size={24} color={palette.text} />
                </TouchableOpacity>
              );
            }

            return (
              <TouchableOpacity
                key={item}
                disabled={disabled}
                onPress={() => {
                  haptics.tap();
                  onPressDigit(item);
                }}
                style={[styles.keyButton, { backgroundColor: palette.card, borderColor: palette.border }]}
                activeOpacity={0.7}
              >
                <Text style={[Typography.currencySub, { color: palette.text, fontSize: 18 }]}>{item}</Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    width: '100%',
    maxWidth: 340,
    alignSelf: 'center',
    gap: 14
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 16
  },
  keyButton: {
    flex: 1,
    height: 60,
    borderRadius: 30,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center'
  },
  digitText: {
    fontSize: 24,
    fontWeight: '700',
    fontFamily: 'monospace'
  }
});
