import { Switch, type SwitchProps } from 'react-native';
import { useTheme } from '../theme/theme-context';

/** 保留系统开关的拖动、触觉与无障碍反馈，只覆盖系统默认的强调色。 */
export function NeutralSwitch({ value, ...props }: SwitchProps) {
  const { colors } = useTheme();
  return <Switch {...props} value={value}
    trackColor={{ false: colors.switchOff, true: colors.accent }}
    thumbColor={value ? colors.textInverse : colors.switchThumb}
    ios_backgroundColor={colors.switchOff} />;
}
