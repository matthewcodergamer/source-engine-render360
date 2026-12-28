// Render360 browser-backed retail file bridge.
//
// This code is linked into the MAIN_MODULE and exported for filesystem_stdio.so.
// Source runs under PROXY_TO_PTHREAD, so the EM_ASM calls below execute on the
// calling Source pthread. Phase 3/4 transfers the user's File objects into that
// worker; FileReaderSync can therefore service synchronous Source/VPK reads
// without copying the retail archives into MEMFS or the Wasm heap permanently.
//
// Keep this bridge on EM_ASM rather than EM_JS. Emscripten emits generated `.sig`
// metadata for EM_JS helpers; in the baseline 4.0.9 MAIN_MODULE + pthread build
// that metadata can land in an invalid optimizer context. Inline asm-const calls
// avoid that generated helper layer while preserving synchronous worker reads.
//
// Only pool workers are given the File objects. Any other thread (the sound
// helper thread streaming music or speech) has its request served by the page,
// which holds the same File objects, and sleeps until the bytes are in place.

#ifdef __EMSCRIPTEN__

#include <emscripten.h>
#include <emscripten/threading.h>
#include <stddef.h>
#include <stdlib.h>
#include <string.h>

// Path of every open handle, so that a thread other than the opener can use it.
// A handle is slot + kSlots * serial. Numbers are not reused, so a File that
// another worker still remembers for a closed handle can never be mistaken for
// a newer one.
static const int kSlots = 4096;
static char *s_paths[kSlots];
static int s_serial;

static int AllocHandle(const char *path)
{
    char *copy = strdup(path);
    for (int i = 1; copy && i < kSlots; i++) {
        char *expected = NULL;
        if (__atomic_compare_exchange_n(&s_paths[i], &expected, copy, false, __ATOMIC_ACQ_REL, __ATOMIC_ACQUIRE))
            return i + kSlots * (__atomic_fetch_add(&s_serial, 1, __ATOMIC_RELAXED) & 0x3ffff);
    }
    free(copy);
    return -1;
}

static const char *HandlePath(int handle)
{
    return handle > 0 ? __atomic_load_n(&s_paths[handle % kSlots], __ATOMIC_ACQUIRE) : NULL;
}

// Set once any worker was given the File objects; without them (the packaged
// demo files) there is nothing to ask the page for.
static bool s_haveRetail;

// Must match Module.render360FileRequest in emscripten/phase3-workerfs.js.
struct PageRequest
{
    volatile uint32_t state; // 0 waiting, 1 being written by the page, 2 done, 3 abandoned
    uint32_t pad;
    double result;
};

static bool HasRetailFiles()
{
    const bool has = EM_ASM_INT({ return globalThis.__render360RetailFileMap ? 1 : 0; }) != 0;
    if (has)
        __atomic_store_n(&s_haveRetail, true, __ATOMIC_RELEASE);
    return has;
}

// Ask the page for a file's size (length 0) or for bytes. Returns -1 on failure.
static double AskPage(const char *path, double offset, void *dest, int length)
{
    if (emscripten_is_main_browser_thread() || !__atomic_load_n(&s_haveRetail, __ATOMIC_ACQUIRE))
        return -1;
    PageRequest *request = (PageRequest *)calloc(1, sizeof(PageRequest));
    if (!request)
        return -1;
    request->result = -1;
    EM_ASM({
        postMessage({ cmd: 'callHandler', handler: 'render360FileRequest', args: [UTF8ToString($0), $1, $2, $3, $4] });
    }, path, offset, dest, length, request);
    const double giveUp = emscripten_get_now() + 5000;
    while (__atomic_load_n(&request->state, __ATOMIC_ACQUIRE) != 2) {
        emscripten_futex_wait(&request->state, __atomic_load_n(&request->state, __ATOMIC_ACQUIRE), 50);
        uint32_t waiting = 0;
        if (emscripten_get_now() > giveUp &&
            __atomic_compare_exchange_n(&request->state, &waiting, 3u, false, __ATOMIC_ACQ_REL, __ATOMIC_ACQUIRE))
            return -1; // the page frees it when it gets there
    }
    const double result = request->result;
    free(request);
    return result;
}

static int OpenInWorker(const char *pathPtr, int handle)
{
    return EM_ASM_INT({
        try {
            if (typeof FileReaderSync === 'undefined') return -1;
            var path = UTF8ToString($0 || 0);
            path = path.split('\\\\').join('/');
            while (path.indexOf('//') >= 0) path = path.split('//').join('/');
            while (path.charAt(0) === '/') path = path.slice(1);
            while (path.indexOf('/./') >= 0) path = path.split('/./').join('/');
            while (path.slice(0, 2) === './') path = path.slice(2);
            path = path.toLowerCase();

            var file = null;
            var files = globalThis.__render360RetailFileMap;
            if (files && typeof files.get === 'function') file = files.get(path) || null;
            if (!file && typeof FS !== 'undefined') {
                try {
                    var resolved = FS.lookupPath('/render360-retail/' + path, { follow: true });
                    var node = resolved && resolved.node;
                    if (node && node.contents && typeof node.contents.slice === 'function') file = node.contents;
                } catch (_) {}
            }
            if (!file) return -1;

            var handles = globalThis.__render360RetailHandles;
            if (!handles) handles = globalThis.__render360RetailHandles = new Map();
            handles.set($1 | 0, file);
            return $1 | 0;
        } catch (e) {
            try { console.error('[Render360 direct file] open failed', e); } catch (_) {}
            return -1;
        }
    }, pathPtr, handle);
}

extern "C" EMSCRIPTEN_KEEPALIVE double render360_browser_file_stat(const char *pathPtr);

extern "C" EMSCRIPTEN_KEEPALIVE int render360_browser_file_open(const char *pathPtr)
{
    if (!pathPtr || render360_browser_file_stat(pathPtr) < 0)
        return -1;
    const int handle = AllocHandle(pathPtr);
    if (handle > 0 && HasRetailFiles())
        OpenInWorker(pathPtr, handle);
    return handle;
}

// True when this worker can read the handle itself.
static bool HandleInWorker(int handle)
{
    if (EM_ASM_INT({ var h = globalThis.__render360RetailHandles; return h && h.has($0 | 0) ? 1 : 0; }, handle))
        return true;
    const char *path = HandlePath(handle);
    return path && HasRetailFiles() && OpenInWorker(path, handle) > 0;
}

extern "C" EMSCRIPTEN_KEEPALIVE double render360_browser_file_size(int handle)
{
    if (!HandleInWorker(handle)) {
        const char *path = HandlePath(handle);
        return path ? render360_browser_file_stat(path) : -1;
    }
    return EM_ASM_DOUBLE({
        try {
            var handles = globalThis.__render360RetailHandles;
            var file = handles && handles.get($0 | 0);
            return file ? Number(file.size || 0) : -1;
        } catch (_) {
            return -1;
        }
    }, handle);
}

extern "C" EMSCRIPTEN_KEEPALIVE int render360_browser_file_read(int handle, double offset, void *dest, int length)
{
    if (!HandleInWorker(handle)) {
        const char *path = HandlePath(handle);
        return path && length > 0 ? (int)AskPage(path, offset, dest, length) : -1;
    }
    return EM_ASM_INT({
        try {
            var handles = globalThis.__render360RetailHandles;
            var file = handles && handles.get($0 | 0);
            if (!file || typeof FileReaderSync === 'undefined') return -1;
            var start = Math.max(0, Math.floor(Number($1) || 0));
            var requested = Math.max(0, $3 | 0);
            if (!requested || start >= file.size) return 0;
            var end = Math.min(file.size, start + requested);
            var buffer = new FileReaderSync().readAsArrayBuffer(file.slice(start, end));
            var bytes = new Uint8Array(buffer);
            HEAPU8.set(bytes, $2 >>> 0);
            return bytes.byteLength | 0;
        } catch (e) {
            try { console.error('[Render360 direct file] read failed', e); } catch (_) {}
            return -1;
        }
    }, handle, offset, dest, length);
}

extern "C" EMSCRIPTEN_KEEPALIVE void render360_browser_file_close(int handle)
{
    EM_ASM({
        try {
            var handles = globalThis.__render360RetailHandles;
            if (handles) handles.delete($0 | 0);
        } catch (_) {}
    }, handle);
    if (handle > 0)
        free(__atomic_exchange_n(&s_paths[handle % kSlots], (char *)NULL, __ATOMIC_ACQ_REL));
}

extern "C" EMSCRIPTEN_KEEPALIVE double render360_browser_file_stat(const char *pathPtr)
{
    if (!HasRetailFiles() && s_haveRetail)
        return AskPage(pathPtr, 0, NULL, 0);
    return EM_ASM_DOUBLE({
        try {
            var path = UTF8ToString($0 || 0);
            path = path.split('\\\\').join('/');
            while (path.indexOf('//') >= 0) path = path.split('//').join('/');
            while (path.charAt(0) === '/') path = path.slice(1);
            while (path.indexOf('/./') >= 0) path = path.split('/./').join('/');
            while (path.slice(0, 2) === './') path = path.slice(2);
            path = path.toLowerCase();

            var file = null;
            var files = globalThis.__render360RetailFileMap;
            if (files && typeof files.get === 'function') file = files.get(path) || null;
            if (!file && typeof FS !== 'undefined') {
                try {
                    var resolved = FS.lookupPath('/render360-retail/' + path, { follow: true });
                    var node = resolved && resolved.node;
                    if (node && node.contents && typeof node.contents.slice === 'function') file = node.contents;
                } catch (_) {}
            }
            return file ? Number(file.size || 0) : -1;
        } catch (_) {
            return -1;
        }
    }, pathPtr);
}

#endif // __EMSCRIPTEN__
