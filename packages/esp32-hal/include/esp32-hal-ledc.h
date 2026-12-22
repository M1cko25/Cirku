// LEDC (hardware PWM) of the ESP32 core. Both APIs work: core 2.x addresses a channel
// (ledcSetup + ledcAttachPin), core 3.x addresses the pin (ledcAttach).
// SPDX-License-Identifier: GPL-3.0-only
#pragma once
#include <stdint.h>

typedef enum {
  NOTE_C, NOTE_Cs, NOTE_D, NOTE_Eb, NOTE_E, NOTE_F,
  NOTE_Fs, NOTE_G, NOTE_Gs, NOTE_A, NOTE_Bb, NOTE_B, NOTE_MAX
} note_t;

// Core 2.x
double ledcSetup(uint8_t channel, double freq, uint8_t resolution_bits);
void ledcAttachPin(uint8_t pin, uint8_t channel);
void ledcDetachPin(uint8_t pin);

// Core 3.x
bool ledcAttach(uint8_t pin, uint32_t freq, uint8_t resolution_bits);
bool ledcAttachChannel(uint8_t pin, uint32_t freq, uint8_t resolution_bits, uint8_t channel);
bool ledcDetach(uint8_t pin);

// Both: `target` is the pin after ledcAttach, else the channel.
bool ledcWrite(uint8_t target, uint32_t duty);
double ledcWriteTone(uint8_t target, double freq);
double ledcWriteNote(uint8_t target, note_t note, uint8_t octave);
uint32_t ledcRead(uint8_t target);
double ledcReadFreq(uint8_t target);
