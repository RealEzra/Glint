package com.ezra.glint;

interface IShizukuShellService {
    void destroy() = 16777114;
    int getUid() = 1;
    String exec(String command) = 2;
    String getAppVolumes() = 3;
    boolean setAppVolume(String packageName, float volume) = 4;
}
