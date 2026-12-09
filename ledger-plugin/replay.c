// Replays real transactions through Ledger's Uniswap plugin (LedgerHQ/app-plugin-uniswap), on a desktop.
//
// It calls the plugin's handlers in the order the Ethereum app calls them: init_contract, one
// provide_parameter per 32-byte word of calldata, finalize, provide_token, query_contract_id, then
// query_contract_ui for every screen. It is the driver of the plugin's own fuzzing harness
// (fuzzing/fuzz_plugin.c), fed with transactions instead of random bytes, and built with the same
// mocks (fuzzing/mocks.c).
//
// What it does not cover: the Ethereum app's own steps before the plugin (the CAL data that routes a
// contract and selector to the plugin) and the token data the CAL holds. Every token is given as
// unknown, which on a device adds a warning and shows the token's address.
//
// Input, one transaction per line: <hash> <to> <from> <value> <calldata>, hex with 0x.
// Output, one JSON object per line: the step where the plugin stopped, or "ok" with its screens.

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "plugin.h"
#include "bip32_utils.h"

void handle_init_contract(ethPluginInitContract_t *parameters);
void handle_provide_parameter(ethPluginProvideParameter_t *parameters);
void handle_finalize(ethPluginFinalize_t *parameters);
void handle_provide_token(ethPluginProvideInfo_t *parameters);
void handle_query_contract_id(ethQueryContractID_t *parameters);
void handle_query_contract_ui(ethQueryContractUI_t *parameters);

static int hexval(int c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

// Returns the number of bytes written, or -1 on a malformed string.
static long unhex(const char *h, uint8_t *out, size_t max) {
    if (h[0] == '0' && (h[1] == 'x' || h[1] == 'X')) h += 2;
    size_t n = strlen(h);
    if (n % 2) return -1;
    if (n / 2 > max) return -1;
    for (size_t i = 0; i < n / 2; i++) {
        int a = hexval(h[2 * i]), b = hexval(h[2 * i + 1]);
        if (a < 0 || b < 0) return -1;
        out[i] = (uint8_t) (a * 16 + b);
    }
    return (long) (n / 2);
}

static void json_string(const char *s) {
    putchar('"');
    for (; *s; s++) {
        unsigned char c = (unsigned char) *s;
        if (c == '"' || c == '\\') printf("\\%c", c);
        else if (c < 0x20 || c > 0x7e) printf("\\u%04x", c);
        else putchar(c);
    }
    putchar('"');
}

#define MAX_CALLDATA (1 << 20)
static char line[4 * MAX_CALLDATA];
static uint8_t data[MAX_CALLDATA];

int main(void) {
    bip32_path_t bip32;  // m/44'/60'/0'/0/0, as in the fuzzing harness
    bip32.length = 5;
    bip32.path[0] = 44 | 0x80000000;
    bip32.path[1] = 60 | 0x80000000;
    bip32.path[2] = 0 | 0x80000000;
    bip32.path[3] = 0;
    bip32.path[4] = 0;

    while (fgets(line, sizeof(line), stdin)) {
        line[strcspn(line, "\r\n")] = 0;
        char *hash = strtok(line, " ");
        char *to = strtok(NULL, " ");
        char *from = strtok(NULL, " ");
        char *value = strtok(NULL, " ");
        char *input = strtok(NULL, " ");
        if (!hash || !to || !from || !value || !input) continue;

        txContent_t content = {0};
        uint8_t from_bytes[ADDRESS_LENGTH], value_bytes[INT256_LENGTH];
        long dlen = unhex(input, data, sizeof(data));
        long vlen = unhex(value, value_bytes, sizeof(value_bytes));
        if (unhex(to, content.destination, ADDRESS_LENGTH) != ADDRESS_LENGTH ||
            unhex(from, from_bytes, ADDRESS_LENGTH) != ADDRESS_LENGTH || dlen < 4 || vlen < 0) {
            printf("{\"hash\":");
            json_string(hash);
            printf(",\"step\":\"bad input line\"}\n");
            continue;
        }
        content.destinationLength = ADDRESS_LENGTH;
        // The Ethereum app hands the value over as RLP gives it: big-endian, no leading zero byte.
        long k = 0;
        while (k < vlen && value_bytes[k] == 0) k++;
        content.value.length = (uint8_t) (vlen - k);
        memcpy(content.value.value, value_bytes + k, (size_t) (vlen - k));
        content.dataPresent = true;

        context_t context;
        ethPluginInitContract_t init_contract = {0};
        init_contract.interfaceVersion = ETH_PLUGIN_INTERFACE_VERSION_LATEST;
        init_contract.selector = data;
        init_contract.txContent = &content;
        init_contract.pluginContext = (uint8_t *) &context;
        init_contract.pluginContextLength = sizeof(context);
        init_contract.bip32 = &bip32;
        handle_init_contract(&init_contract);
        printf("{\"hash\":");
        json_string(hash);
        if (init_contract.result != ETH_PLUGIN_RESULT_OK) {
            printf(",\"step\":\"init\",\"result\":%d}\n", init_contract.result);
            continue;
        }
        // The mocks derive a placeholder key: the plugin's own address becomes the signer's.
        memcpy(context.own_address, from_bytes, ADDRESS_LENGTH);

        long word = -1;
        for (long i = 4; i + 32 <= dlen; i += 32) {
            ethPluginProvideParameter_t provide_param = {0};
            provide_param.parameter = data + i;
            provide_param.parameterOffset = (uint32_t) i;
            provide_param.pluginContext = (uint8_t *) &context;
            provide_param.txContent = &content;
            handle_provide_parameter(&provide_param);
            if (provide_param.result != ETH_PLUGIN_RESULT_OK) {
                word = (i - 4) / 32;
                break;
            }
        }
        if (word >= 0) {
            printf(",\"step\":\"parameter\",\"word\":%ld,\"words\":%ld}\n", word, (dlen - 4) / 32);
            continue;
        }
        if ((dlen - 4) % 32) {
            printf(",\"step\":\"calldata not a whole number of words\"}\n");
            continue;
        }

        const uint8_t placeholder[ADDRESS_LENGTH] = {0xee, 0xee, 0xee, 0xee, 0xee, 0xee, 0xee,
                                                     0xee, 0xee, 0xee, 0xee, 0xee, 0xee, 0xee,
                                                     0xee, 0xee, 0xee, 0xee, 0xee, 0xee};
        ethPluginFinalize_t finalize = {0};
        finalize.pluginContext = (uint8_t *) &context;
        finalize.address = placeholder;
        finalize.txContent = &content;
        handle_finalize(&finalize);
        if (finalize.result != ETH_PLUGIN_RESULT_OK) {
            printf(",\"step\":\"finalize\"}\n");
            continue;
        }

        ethPluginProvideInfo_t provide_info = {0};
        if (finalize.tokenLookup1 || finalize.tokenLookup2) {
            provide_info.pluginContext = (uint8_t *) &context;
            provide_info.txContent = &content;
            provide_info.item1 = NULL;  // unknown to the CAL
            provide_info.item2 = NULL;
            handle_provide_token(&provide_info);
            if (provide_info.result != ETH_PLUGIN_RESULT_OK) {
                printf(",\"step\":\"token\"}\n");
                continue;
            }
        }

        char name[32] = {0}, version[32] = {0};
        ethQueryContractID_t query_id = {0};
        query_id.pluginContext = (uint8_t *) &context;
        query_id.txContent = &content;
        query_id.name = name;
        query_id.nameLength = sizeof(name);
        query_id.version = version;
        query_id.versionLength = sizeof(version);
        handle_query_contract_id(&query_id);
        if (query_id.result != ETH_PLUGIN_RESULT_OK) {
            printf(",\"step\":\"contract id\"}\n");
            continue;
        }

        int screens = finalize.numScreens + provide_info.additionalScreens;
        printf(",\"step\":\"ok\",\"name\":");
        json_string(name);
        printf(",\"intent\":");
        json_string(version);
        printf(",\"screens\":[");
        for (int s = 0; s < screens; s++) {
            char title[32] = {0};
            char msg[79] = {0};
            ethQueryContractUI_t query_ui = {0};
            query_ui.title = title;
            query_ui.titleLength = sizeof(title);
            query_ui.msg = msg;
            query_ui.msgLength = sizeof(msg);
            query_ui.pluginContext = (uint8_t *) &context;
            query_ui.txContent = &content;
            query_ui.screenIndex = (uint8_t) s;
            handle_query_contract_ui(&query_ui);
            if (s) putchar(',');
            if (query_ui.result != ETH_PLUGIN_RESULT_OK) {
                printf("\"(screen error)\"");
                continue;
            }
            putchar('[');
            json_string(title);
            putchar(',');
            json_string(msg);
            putchar(']');
        }
        printf("]}\n");
    }
    return 0;
}
