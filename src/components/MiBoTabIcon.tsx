import Svg, { Circle, G, Path } from 'react-native-svg';
import type { MintBotStyle } from '../mibo/types';

// 用户提供的「六款线稿 / 有嘴」。保留路径、线宽、填色与变换，黑色采用底栏主题色。
const portraits = {
  maid: (ink: string) => (
    <G transform="translate(-17 0)">
      <Path d="M60 76C43 62 49 35 71 34Q77 12 99 20C111 4 131 7 144 15C159 6 178 6 190 20Q213 13 218 34C242 35 246 62 227 78" strokeWidth={7.5} />
      <Path d="M60 76C88 11 195 9 227 78" strokeWidth={7.5} />
      <G>
        <Path d="M101 213C60 222 36 190 47 133C51 110 49 84 71 65C105 34 171 35 207 63C228 79 235 99 236 123C238 153 251 173 232 198Q218 219 189 213" />
        <Path d="M67 147C99 145 102 86 132 77C138 98 150 104 166 106" />
        <Path d="M114 92Q113 111 130 120M75 145Q73 164 81 170M214 130Q220 155 209 170" />
        <Path d="M81 170C84 243 206 243 209 170" />
      </G>
      <Path transform="translate(-19 -12)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <G>
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M103.5 161a11.5 16.5 0 1 0 23 0a11.5 16.5 0 1 0 -23 0ZM109.25 155.2a4.25 4.25 0 1 0 8.5 0a4.25 4.25 0 1 0 -8.5 0Z" />
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M163.5 161a11.5 16.5 0 1 0 23 0a11.5 16.5 0 1 0 -23 0ZM169.25 155.2a4.25 4.25 0 1 0 8.5 0a4.25 4.25 0 1 0 -8.5 0Z" />
        <Path d="M106 153Q100 153 98 148M184 153Q190 153 192 148" strokeWidth={5.4} />
      </G>
      <Path d="M104 184l-3 5M114 185l-3 5M179 185l-3 5M189 184l-3 5" strokeWidth={4.5} />
      <G>
        <Path d="M135 189Q145 200 155 189" strokeWidth={6} />
      </G>
    </G>
  ),
  energy: () => (
    <G transform="translate(0 0)">
      <G>
        <Path d="M71 63C45 58 36 99 10 86C13 100 22 108 35 110C9 132 8 168 35 187C29 170 34 154 45.5 144" />
        <Path d="M25 87C31 50 59 24 82 42M54 39C64 10 92 13 100 44" />
        <Path d="M71 65Q71 44 88 41Q98 39 105 46" />
      </G>
      <G>
        <Path d="M101 213C60 222 36 190 47 133C51 110 49 84 71 65C105 34 171 35 207 63C228 79 235 99 236 123C238 153 251 173 232 198Q218 219 189 213" />
        <Path d="M67 147C99 145 102 86 132 77C138 98 150 104 166 106" />
        <Path d="M114 92Q113 111 130 120M75 145Q73 164 81 170M214 130Q220 155 209 170" />
        <Path d="M81 170C84 243 206 243 209 170" />
      </G>
      <Path transform="translate(-19 -12)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <G>
        <Path d="M101 166Q114 146 128 166M162 166Q176 146 189 166" strokeWidth={8} />
      </G>
      <Path d="M104 184l-3 5M114 185l-3 5M179 185l-3 5M189 184l-3 5" strokeWidth={4.5} />
      <G>
        <Path d="M133 187Q145 205 157 187" strokeWidth={6.5} />
      </G>
    </G>
  ),
  overtime: (ink: string) => (
    <G transform="translate(-17 0)">
      <Path d="M101 213C51 226 27 198 44 153Q26 149 27 127C56 147 42 45 141 42C210 36 226 88 244 127Q260 157 241 177Q246 216 189 213" strokeWidth={7.5} />
      <Path d="M71 134Q106 130 129 75Q139 94 166 100M114 102Q115 114 130 118M83 173C86 243 205 243 207 173M142 162Q145 158 148 162M80 155L56 146M210 155L234 146M143 41C133 4 93 8 94 34Q108 16 128 42" strokeWidth={7.5} />
      <Path transform="translate(3 -4) scale(.88)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <G strokeWidth={6.5}>
        <Circle cx={111} cy={160} r={31} />
        <Circle cx={179} cy={160} r={31} />
      </G>
      <G>
        <Path stroke="none" fill={ink} fillRule="evenodd" d="M100 157h22v5a11 12 0 0 1 -22 0ZM106 162a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0Z" />
        <Path stroke="none" fill={ink} fillRule="evenodd" d="M168 157h22v5a11 12 0 0 1 -22 0ZM174 162a3.4 3.4 0 1 0 6.8 0a3.4 3.4 0 1 0 -6.8 0Z" />
        <Path d="M98 156H124M166 156H192" strokeWidth={5.6} />
      </G>
      <G>
        <Path d="M137 197Q145 202 153 197" strokeWidth={5.5} />
      </G>
    </G>
  ),
  builder: (ink: string) => (
    <G transform="translate(-6 -6)">
      <Path d="M53 104C51 75 74 42 116 32M174 32C216 42 239 75 237 104M113 66L116 36Q117 23 129 23H161Q173 23 174 36L177 66" strokeWidth={7.5} />
      <Path d="M52 104Q145 74 238 104C253 110 249 128 234 125Q145 100 56 125C39 128 38 110 52 104Z" strokeWidth={7.5} />
      <Path d="M56 125C52 141 44 162 50 183M234 125C238 159 256 216 190 212M74 123Q72 156 81 170C84 243 206 243 209 170Q217 147 216 123" strokeWidth={7.5} />
      <Path d="M77 146Q104 142 121 114M128 114Q154 141 213 128" strokeWidth={7.5} />
      <Path transform="translate(-7 -31) scale(.72)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <Path d="M74 164Q54 163 54 182Q35 184 38 205Q23 213 31 226L53 231Q70 226 67 206Q84 201 82 178M54 182Q63 183 69 191M38 205Q47 204 55 213M31 226Q17 230 21 244Q36 245 48 230" strokeWidth={7.5} />
      <G>
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M104.3 166a10.7 13 0 1 0 21.4 0a10.7 13 0 1 0 -21.4 0ZM109.7 162a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0Z" />
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M164.3 166a10.7 13 0 1 0 21.4 0a10.7 13 0 1 0 -21.4 0ZM169.7 162a3.8 3.8 0 1 0 7.6 0a3.8 3.8 0 1 0 -7.6 0Z" />
        <Path d="M108 142L122 146M168 146L182 142" strokeWidth={5.6} />
      </G>
      <Path d="M104 184l-3 5M114 185l-3 5M179 185l-3 5M189 184l-3 5" strokeWidth={4.5} />
      <G>
        <Path d="M135 189Q145 200 155 189" strokeWidth={6} />
      </G>
    </G>
  ),
  teacher: (ink: string) => (
    <G transform="translate(-17 0)">
      <Path d="M101 213Q68 222 43 197Q51 197 48 178C44 157 44 139 49 118C61 61 94 41 142 41C201 39 233 76 237 140C239 172 231 187 246 194Q225 219 189 213" strokeWidth={7.5} />
      <Path d="M63 135C89 134 114 105 128 72Q140 99 166 106M111 104Q111 116 127 123M75 133Q69 171 92 178M216 131Q220 162 199 178M81 170C84 243 206 243 209 170" strokeWidth={7.5} />
      <Path transform="translate(-19 -12)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <G>
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M104 163a11 14.5 0 1 0 22 0a11 14.5 0 1 0 -22 0ZM109.5 158.5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" />
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M164 163a11 14.5 0 1 0 22 0a11 14.5 0 1 0 -22 0ZM169.5 158.5a4 4 0 1 0 8 0a4 4 0 1 0 -8 0Z" />
        <Path d="M105 139Q112 134 122 138M167 138Q176 134 184 139" strokeWidth={5.4} />
      </G>
      <Path d="M104 184l-3 5M114 185l-3 5M179 185l-3 5M189 184l-3 5" strokeWidth={4.5} />
      <G>
        <Path d="M135 190Q145 198 155 188" strokeWidth={5.6} />
      </G>
    </G>
  ),
  catgirl: (ink: string) => (
    <G transform="translate(-17 0)">
      <Path d="M56 85C48 71 49 28 58 19Q67 12 105 47M185 49Q223 11 232 19C240 27 243 69 232 93" strokeWidth={7.5} />
      <Path d="M67 68L67 42L84 56M206 60L222 42L222 77" strokeWidth={5.7} />
      <G>
        <Path d="M101 213C60 222 36 190 47 133C51 110 49 84 71 65C105 34 171 35 207 63C228 79 235 99 236 123C238 153 251 173 232 198Q218 219 189 213" />
        <Path d="M67 147C99 145 102 86 132 77C138 98 150 104 166 106" />
        <Path d="M114 92Q113 111 130 120M75 145Q73 164 81 170M214 130Q220 155 209 170" />
        <Path d="M81 170C84 243 206 243 209 170" />
      </G>
      <Path transform="translate(-19 -12)" d="M211 92C215 92 215 106 222 110C227 113 236 113 236 117S224 122 221 126C217 130 217 143 212 143S206 131 202 127C198 123 185 123 185 118S198 112 202 108C206 104 207 92 211 92Z" />
      <G>
        <Path fill={ink} stroke="none" fillRule="evenodd" d="M102.6 161a12.4 17.2 0 1 0 24.8 0a12.4 17.2 0 1 0 -24.8 0ZM108.9 155.2a4.6 4.6 0 1 0 9.2 0a4.6 4.6 0 1 0 -9.2 0Z" />
        <Path d="M187 150L164 162L187 167" strokeWidth={7.8} />
      </G>
      <Path d="M104 184l-3 5M114 185l-3 5M179 185l-3 5M189 184l-3 5" strokeWidth={4.5} />
      <G>
        <Path d="M133 190Q139 198 145 190Q151 198 157 190" strokeWidth={5.6} />
      </G>
    </G>
  ),
} satisfies Record<Exclude<MintBotStyle, 'catgirl-nap'>, (ink: string) => React.JSX.Element>;

export function miboTabPortrait(style?: MintBotStyle): keyof typeof portraits {
  return style === 'catgirl-nap' ? 'catgirl'
    : style && Object.hasOwn(portraits, style) ? style : 'maid';
}

export function MiBoTabIcon({ style, size, color }: { style?: MintBotStyle; size: number; color: string }) {
  const portrait = portraits[miboTabPortrait(style)];
  return <Svg width={size} height={size} viewBox="0 0 256 256" fill="none" stroke={color} strokeWidth={7.5}
    strokeLinecap="round" strokeLinejoin="round">
    {portrait(color)}
  </Svg>;
}
