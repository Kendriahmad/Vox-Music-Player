; VOX Custom Installer UI & Publisher Metadata — Corvus Club

VIAddVersionKey "CompanyName" "Corvus Club"
VIAddVersionKey "Comments" "VOX Local Desktop Music Player by Corvus Club"

; Custom VOX Swiss Warm-Light + Obsidian/Vermilion MUI2 styling
!define MUI_BGCOLOR "F6F5F1"
!define MUI_TEXTCOLOR "121212"
!define MUI_ABORTWARNING

!define MUI_HEADERIMAGE_RIGHT
!define MUI_HEADERIMAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_WELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight
!define MUI_UNWELCOMEFINISHPAGE_BITMAP "${TAURIDIR}\nsis\sidebar.bmp"
!define MUI_UNWELCOMEFINISHPAGE_BITMAP_STRETCH AspectFitHeight

!define MUI_WELCOMEPAGE_TITLE "Welcome to VOX"
!define MUI_WELCOMEPAGE_TITLE_3LINES
!define MUI_WELCOMEPAGE_TEXT "Minimalist local music player by Corvus Club.$\r$\n$\r$\n• 100% local audio — zero ads, zero distractions$\r$\n• 10 handcrafted themes & live visualizers$\r$\n• Offline synced lyrics cached automatically$\r$\n$\r$\nClick Next to install VOX on your PC."

!define MUI_FINISHPAGE_TITLE "VOX is ready to spin"
!define MUI_FINISHPAGE_TITLE_3LINES
!define MUI_FINISHPAGE_TEXT "VOX has been installed on your computer.$\r$\nDrop in your local FLAC, WAV, MP3, M4A, or OGG files and press play.$\r$\n$\r$\nClick Finish to close setup."
!define MUI_FINISHPAGE_RUN_TEXT "Launch VOX now"
!define MUI_FINISHPAGE_LINK "VOX by Corvus Club on GitHub"
!define MUI_FINISHPAGE_LINK_LOCATION "https://github.com/Kendriahmad/Vox-Music-Player"
