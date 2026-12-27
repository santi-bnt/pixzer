#include <stdbool.h>
#include <stdint.h>
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "libretro.h"
#include <emscripten.h>

static unsigned buttons;
static unsigned width;
static unsigned height;
static uint32_t pixels[256 * 224];
static int16_t audio[8192 * 2];
static unsigned audio_frames;
static unsigned audio_rate = 32768;
static unsigned polled_buttons;
static bool loaded;

static void host_log(enum retro_log_level level, const char *format, ...)
{
    if (level < RETRO_LOG_WARN) return;
    char message[512];
    va_list arguments;
    va_start(arguments, format);
    vsnprintf(message, sizeof(message), format, arguments);
    va_end(arguments);
    EM_ASM({
        const text = UTF8ToString($0);
        if ($1 >= 3) console.error("SameBoy: " + text);
        else console.warn("SameBoy: " + text);
    }, message, level);
}

static bool environment(unsigned command, void *data)
{
    if (command == RETRO_ENVIRONMENT_GET_INPUT_BITMASKS) return true;
    if (command == RETRO_ENVIRONMENT_GET_LOG_INTERFACE && data) {
        ((struct retro_log_callback *)data)->log = host_log;
        return true;
    }
    if (command == RETRO_ENVIRONMENT_SET_PIXEL_FORMAT) {
        return data && *(const enum retro_pixel_format *)data == RETRO_PIXEL_FORMAT_XRGB8888;
    }
    if (command == RETRO_ENVIRONMENT_GET_SYSTEM_DIRECTORY) {
        if (data) *(const char **)data = "/";
        return true;
    }
    if (command == RETRO_ENVIRONMENT_GET_VARIABLE) {
        if (data) ((struct retro_variable *)data)->value = NULL;
        return true;
    }
    if (command == RETRO_ENVIRONMENT_GET_CAN_DUPE) {
        if (data) *(bool *)data = true;
        return true;
    }
    return false;
}

static void video_refresh(const void *data, unsigned w, unsigned h, size_t pitch)
{
    if (!data || w > 256 || h > 224) return;
    width = w;
    height = h;
    for (unsigned y = 0; y < h; ++y) {
        memcpy(&pixels[y * w], (const uint8_t *)data + y * pitch, w * sizeof(uint32_t));
    }
}

static size_t audio_batch(const int16_t *data, size_t frames)
{
    const size_t accepted = frames;
    size_t room = 8192u - audio_frames;
    if (frames > room) frames = room;
    memcpy(audio + audio_frames * 2u, data, frames * 2u * sizeof(int16_t));
    audio_frames += (unsigned)frames;
    /* Libretro requires the frontend to report consumption; discard overflow
       rather than return zero and deadlock SameBoy's frame loop. */
    return accepted;
}

static void input_poll(void) {}

static int16_t input_state(unsigned port, unsigned device, unsigned index, unsigned id)
{
    (void)index;
    if (port || device != RETRO_DEVICE_JOYPAD) return 0;
    if (id == RETRO_DEVICE_ID_JOYPAD_MASK) {
        polled_buttons = buttons;
        return (int16_t)buttons;
    }
    if (id >= 16) return 0;
    return (buttons & (1u << id)) ? 1 : 0;
}

int pz_init(void)
{
    retro_set_environment(environment);
    retro_set_video_refresh(video_refresh);
    retro_set_audio_sample_batch(audio_batch);
    retro_set_input_poll(input_poll);
    retro_set_input_state(input_state);
    retro_init();
    return retro_api_version() == RETRO_API_VERSION ? 1 : 0;
}

int pz_load(const uint8_t *rom, size_t size)
{
    if (!rom || size < 0x150 || size > 16u * 1024u * 1024u) return 0;
    struct retro_game_info game = { .path = "game.gb", .data = rom, .size = size, .meta = NULL };
    loaded = retro_load_game(&game);
    if (loaded) {
        struct retro_system_av_info info;
        memset(&info, 0, sizeof(info));
        retro_get_system_av_info(&info);
        if (info.timing.sample_rate > 8000 && info.timing.sample_rate < 192000) {
            audio_rate = (unsigned)info.timing.sample_rate;
        }
    }
    return loaded ? 1 : 0;
}

void pz_run(void)
{
    if (!loaded) return;
    audio_frames = 0;
    retro_run();
}

void pz_set_buttons(unsigned value) { buttons = value & 0xffffu; }
unsigned pz_width(void) { return width; }
unsigned pz_height(void) { return height; }
uint32_t *pz_pixels(void) { return pixels; }
unsigned pz_audio_frames(void) { return audio_frames; }
unsigned pz_audio_rate(void) { return audio_rate; }
unsigned pz_polled_buttons(void) { return polled_buttons; }
int16_t *pz_audio(void) { return audio; }
void *pz_battery_ptr(void) { return retro_get_memory_data(RETRO_MEMORY_SAVE_RAM); }
size_t pz_battery_size(void) { return retro_get_memory_size(RETRO_MEMORY_SAVE_RAM); }
size_t pz_state_size(void) { return loaded ? retro_serialize_size() : 0; }
int pz_save(uint8_t *out, size_t size) { return loaded && retro_serialize(out, size); }
int pz_restore(const uint8_t *in, size_t size) { return loaded && retro_unserialize(in, size); }
int pz_restore_battery(const uint8_t *in, size_t size)
{
    if (!loaded || (!in && size)) return 0;
    void *target = retro_get_memory_data(RETRO_MEMORY_SAVE_RAM);
    size_t target_size = retro_get_memory_size(RETRO_MEMORY_SAVE_RAM);
    if (!target_size) return size == 0;
    if (!target || size != target_size) return 0;
    memcpy(target, in, size);
    return 1;
}
void pz_reset(void) { if (loaded) retro_reset(); }
void pz_unload(void) { if (loaded) { retro_unload_game(); loaded = false; } }
void pz_deinit(void) { pz_unload(); retro_deinit(); }
