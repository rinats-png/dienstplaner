#!/usr/bin/env bash
# Ausschließlich der aktuelle Arbeitsbaum, ohne Netzwerk oder fremde Protokolle.
set -eu
export GIT_OPTIONAL_LOCKS=0
git status --short --branch
git rev-parse --verify HEAD
