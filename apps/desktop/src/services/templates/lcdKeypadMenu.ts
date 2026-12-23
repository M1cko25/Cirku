import type { ProjectTemplate } from '@/types/templates'
import { TemplateBuilder } from './builder'
import { LCD_MENU_UNO } from './firmwarePhase9'

/** Uno + LCD keypad shield: no wires at all, the keys move through a small menu. */
export const lcdKeypadMenuTemplate: ProjectTemplate = {
  meta: {
    id: 'lcd-keypad-menu',
    name: 'LCD keypad menu',
    description: 'UP and DOWN move through a menu on the LCD, SELECT switches an item on or off.',
    boards: ['Arduino Uno', 'LCD keypad shield'],
    pictureParts: ['uno', 'shield_lcd_keypad'],
  },
  build(options) {
    const b = new TemplateBuilder('LCD keypad menu', options)
    b.part('uno-1', 'uno', 'Uno', 0, 0.05)
      .mounted('lcd-1', 'shield_lcd_keypad', 'LCD keypad shield', 'uno-1', 'arduino_r3')
      .firmware('uno-1', 'arduino', LCD_MENU_UNO)
      .view([0, 0, 0.05], [0.02, 0.15, 0.2])
    return b.doc
  },
}
