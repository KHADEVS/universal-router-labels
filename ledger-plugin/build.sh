#!/bin/bash
# Builds replay.c against Ledger's Uniswap plugin, the way the plugin's own fuzzing harness is built
# (fuzzing/CMakeLists.txt of LedgerHQ/app-plugin-uniswap), without the fuzzing engine.
#
# usage: build.sh <app-plugin-uniswap checkout, with its ethereum-plugin-sdk submodule> <Ledger C SDK> <output binary>
# Tested with the plugin at 653ecf31e620d8aec1517d7ed95ad7e02123b375 (version 1.5.1, the commit of its
# device release tags), its plugin SDK at b2a2fec11ebd770ba07a390f241a32919aec887d, the C SDK v26.6.5
# and clang 18.
set -euo pipefail
PLUGIN=$1
SDK=$2
OUT=$3
HERE=$(cd "$(dirname "$0")" && pwd)

SOURCES=$(ls "$PLUGIN"/src/*.c; ls "$PLUGIN"/ethereum-plugin-sdk/src/*.c | grep -v '/main\.c$')
clang -std=gnu11 -O1 -g -fsanitize=address,undefined -fsanitize-recover=address \
  -Wno-implicit-function-declaration -Wno-gnu-zero-variadic-macro-arguments \
  -DAPPNAME='"PluginBoilerplate"' -DIO_HID_EP_LENGTH=64 -DHAVE_ECC -DHAVE_ECC_WEIERSTRASS \
  -DHAVE_SECP_CURVES -DHAVE_ECC_TWISTED_EDWARDS -DHAVE_ED_CURVES -DHAVE_ECDSA -DHAVE_EDDSA \
  -DHAVE_HASH -DHAVE_BLAKE2 -DHAVE_SHA224 -DHAVE_SHA256 -DHAVE_SHA3 -DHAVE_SHA512 \
  -DOS_IO_SEPH_BUFFER_SIZE=300 \
  -I"$SDK"/include -I"$SDK"/io/include -I"$SDK"/io_legacy/include -I"$SDK"/lib_standard_app \
  -I"$SDK"/lib_cxng/include -I"$SDK"/lib_cxng/src -I"$SDK"/target/nanox/include \
  -I"$PLUGIN"/ethereum-plugin-sdk/src -I"$PLUGIN"/src \
  $SOURCES "$PLUGIN"/fuzzing/mocks.c "$HERE"/replay.c \
  "$SDK"/src/ledger_assert.c "$SDK"/lib_standard_app/format.c \
  "$SDK"/lib_cxng/src/cx_hash.c "$SDK"/lib_cxng/src/cx_sha256.c "$SDK"/lib_cxng/src/cx_sha512.c \
  "$SDK"/lib_cxng/src/cx_sha3.c "$SDK"/lib_cxng/src/cx_blake2b.c "$SDK"/lib_cxng/src/cx_utils.c \
  "$SDK"/lib_cxng/src/cx_ram.c \
  -o "$OUT"
echo "built $OUT"
