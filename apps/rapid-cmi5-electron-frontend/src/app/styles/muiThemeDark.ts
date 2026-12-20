import { createTheme } from '@mui/material/styles';

export const primaryDateStyle = 'MM/dd/yyyy';
export const primaryTimeStyle = 'H:mm';
export const timeStyleWithSeconds = 'H:mm:ss';

export const dividerColor = '#2E2E2E';

const tabHeight = '38px';
const tooltipColor = '#6F96FF'; //'#303030';
const tooltipOutline = '0px solid #5c4d4d'; //'2px solid #505050';
const tooltipPadding = '4px 16px';

const colorPop = true;
const mainColor = '#6F96FF'; //icons, button fills
const hoverMainColor = '#8cadfa'; //button hover

export const darkTheme = createTheme({
  palette: {
    error: {
      main: '#fc5451', // textfield error and helper text
    },
    mode: 'dark',
    primary: {
      main: '#6F96FF',
      dark: '#3C59A2',
      light: hoverMainColor,
      contrastText: '#fff',
    },
    secondary: {
      main: '#6F96FF',
      dark: '#3C59A2',
      light: '#6F96FF',
      contrastText: '#FFFFFF',
    },
    text: {
      primary: '#fff',
      secondary: 'rgba(255, 255, 255, 0.85)',
      disabled: 'rgba(255, 255, 255, 0.6)',
      // @ts-expect-error The hint colour is not declared in the theme types.
      hint: 'rgba(255, 255, 255, 0.6)',
      interactable: '#ffffffe8', // white @ 90% opacity
    },
    background: {
      paper: '#212125',
      default: '#282b30',
    },
  },
  accordion: {
    borderBottom: `1px solid #36393e`,
    backgroundColor: '#282b30',
    borderColor: '#36393e',
    titleBackgroundColor: '#282b30',
  },
  activity: { backgroundColor: '#1e2d54' },
  breadcrumbs: {
    default: '#C8C8C8', //disabled breadcrumb text
    // @ts-expect-error The underline key is not declared in the theme types.
    underline: mainColor,
    hoverColor: '#a8a7a7',
    hoverBackground: '#FFC84020',
  },
  button: {
    disabledBackgroundColor: '#293658', //'#07128580',
    disabledColor: '#C1C9DB99',
    gradient: 'linear-gradient(180deg, #405CA7 0%, #2C4B93 100%)',
    minorBackgroundColor: '#213157', //'#333333',
    // @ts-expect-error The indicatorColor key is not declared in the theme types.
    indicatorColor: mainColor, //leading action row icon, should match override in MUIListItem
    iconColor: mainColor, //action row icon color, should match override MUIIconButton
  },
  card: {
    default: 'linear-gradient(180deg, #3E5BA5BF 0%, #2E4C94BF 100%)',
    borderColor: '#8AA6D0',
    defaultHover: 'linear-gradient(180deg, #8AA6D0 0%, #8AA6D0 100%)',

    titleColor: '#FFFFFF', // white
    instructionsColor: colorPop ? '#edb445' : '#edb445', //unused
    formInstructionsColor: '#212125',
  },
  form: {
    backgroundColor: '#282b30',
  },
  gradients: {
    background: '#3c59a24c',
    backgroundHover: '#3C59A22B',
    backgroundGradient:
      'linear-gradient(135deg, #282b30 0%, #212125 50%, #282b30D9 100%)',
    backgroundPanel: '#3a3e4480',
    backgroundRadial:
      'radial-gradient(circle at 20% 30%, #3C59A259 0%, transparent 70%), radial-gradient(circle at 80% 70%, #3C59A24D 0%, transparent 60%)',
  },
  header: {
    border: '#ffffffb0',
    buttonColor: '#C5C5C5',
    // @ts-expect-error The selColor key is not declared in the theme types.
    selColor: '#A5BEFF',
    default: '#282b30',
    hoverColor: '#FFFFFF',
    light: '#9AA8CD', //loading bar color
    dark: '#333',
    title: '#ffffffc0', // white @ 80% opacity
    underline: '#666666', //'DarkGray', //divider OR parting line
  },
  input: {
    outlineColor: '#464646', //see overrides below MuiFilledInput, MuiFilledInput+MuiOutlinedInput
    fill: '#26272C',
    disabledFill: '#26272C',
    // @ts-expect-error The disabledOutline key is not declared in the theme types.
    disabledOutline: '#26272C',
    disabledOutlineColor: '#26272C', //before making outline color match fill  '#36393E',
  },
  nav: {
    fill: '',
    fillSelected: '#3D4047', // Package Menu
    icon: '#ffffffc0',
    iconSelected: '#FFC840', //unused
    border: '#666666', // Package Menu
    borderSelected: '#FFC840', //unused
    currentTabIndicator: '#6F96FF',
    currentTabIndicatorText: '#1e2d54',
    deselectedTab: '#3C59A2', //primary 80%
    deselectedTabText: '#ffffff', //'#323232D9',
    deselectedTabBorder: '#2A3F75', //60%
    selectedTab: '#2A3F75',
    selectedTabBorder: '#4a6bc0',
    selectedTabText: '#ffffff',
    shouldColorTabIndicator: true,
    progressBar: '#4a4a4a',
    progressBarFill: '#6F96FF',
    tabHover: '#4a6bc0',
    tabPanel: '#1e2d54',
  },
  scenarioDesigner: {
    toolIcon: mainColor,
    toolIconBorder: mainColor,
    toolIconBackground: '#212125',
    mapBackground: '#212125',
    mapPanel: '#282b30',
    mapPanelOutline: '#666666',
    mapPanelText: 'rgba(255, 255, 255, 0.6)',
  },
  typography: {
    fontFamily: [
      'Roboto',
      'BarlowCondensed',
      'Helvetica',
      'Arial',
      'sans-serif',
    ].join(','),
    h1: {
      fontSize: 36,
    },
    h2: {
      fontSize: 28,
    },
    h3: {
      fontSize: 24,
      fontWeight: 'bold',
    },
    h4: {
      fontSize: 20,
      fontWeight: 'bold',
    },
    h5: {
      fontSize: 18,
      fontWeight: 'bold',
    },
    h6: {
      fontSize: 16,
      fontWeight: 'bold',
    },
    button: {
      fontWeight: 'bold',
    },
  },
  components: {
    MuiCssBaseline: {
      styleOverrides: {
        body: {
          '*::-webkit-scrollbar-track': {
            backgroundColor: '#212124',
          },
          '*::-webkit-scrollbar-thumb, & *::-webkit-scrollbar-thumb': {
            borderRadius: '8px',
            backgroundColor: '#808080b0',
            border: '2px solid #212124',
            minHeight: '48px',
            maxHeight: '120px',
          },
          '*::-webkit-scrollbar-thumb:hover, & *::-webkit-scrollbar-thumb:hover':
            {
              backgroundColor: '#6F96FF80',
              cursor: 'pointer',
            },
          '*::-webkit-scrollbar': {
            width: '12px',
            height: '8px',
          },
          '*::-webkit-scrollbar-corner, & *::-webkit-scrollbar-corner': {
            backgroundColor: '#transparent',
          },
        },
      },
    },
    MuiAlert: {
      styleOverrides: {
        root: {
          border: '1px solid',
          backgroundColor: '#383838',
          '& .MuiAlert-action': {
            '& .MuiIconButton-root': {
              color: '#b0b0b0', //close button
              '&:hover': { color: '#fff', background: '#ffffff1a' },
            },
          },
        },
        standardInfo: {
          backgroundColor: '#22282F',
          color: 'white',
          borderColor: '#03a9f4BF', //25%

          '& .MuiAlert-icon': { color: '#03a9f4BF' },
          '& .MuiAlert-action': {
            color: 'white',
            '& .MuiIconButton-root': {
              color: 'white', //close button
              '&:hover': { background: '#0288d1' }, //10% opacity
            },
          },
        }, //palette.info.main
        standardWarning: {
          backgroundColor: '#372E27',
          color: 'white',
          borderColor: '#ff9800BF',
          '& .MuiAlert-icon': { color: '#ff9800BF' },
          '& .MuiAlert-action': {
            color: 'white',
            '& .MuiIconButton-root': {
              color: 'white', //close button
              '&:hover': { background: '#ed6c02' }, //10% opacity
            },
          },
        }, //palette.warning.main
        standardError: {
          backgroundColor: '#35282A',
          color: 'white',
          borderColor: '#ef5350BF',
          '& .MuiAlert-icon': { color: '#ef5350BF' },
          '& .MuiAlert-action': {
            color: 'white',
            '& .MuiIconButton-root': {
              color: 'white', //close button
              '&:hover': { background: '#d32f2f' },
            },
          },
        }, //palette.error.main
        standardSuccess: {
          backgroundColor: '#2B362D',
          color: 'white',
          borderColor: '#4caf50BF',
          '& .MuiAlert-icon': { color: '#4caf50BF' },
          '& .MuiAlert-action': {
            color: 'white',
            '& .MuiIconButton-root': {
              color: 'white', //close button
              '&:hover': { background: '#2e7d32' }, //10% opacity
            },
          },
        }, //palette.success.main},
      },
    },
    MuiAutocomplete: {
      styleOverrides: {
        root: {
          '& .MuiAutocomplete-popupIndicator': {
            //dropdown arrow
            color: '#6F96FF', //primary.main
            bottom: '6px', //vertically centers
          },
          '& .MuiAutocomplete-clearIndicator': {
            //clear X button
            color: '#6F96FF', //primary.main
            bottom: '6px', //vertically centers
          },
        },
      },
    },
    MuiDialog: {
      styleOverrides: {
        paperWidthSm: {
          borderStyle: 'solid',
          borderColor: '#333',
          minWidth: 480,
        },
        paperWidthMd: {
          overflow: 'hidden',
          width: 'auto',
        },
        paper: {
          backgroundColor: '#282b30',
        },
      },
    },
    MuiFormHelperText: {
      defaultProps: {
        component: 'div', //forces form helper text to render as a div to avoid jest Warning: validateDOMNesting
      },
    },
    MuiTooltip: {
      styleOverrides: {
        arrow: {
          '&:before': {
            color: tooltipColor,
            border: tooltipOutline,
          },
        },
        tooltip: {
          fontSize: 13,
          fontWeight: 'bold',
          backgroundColor: tooltipColor,
          border: tooltipOutline,
          padding: tooltipPadding,
        },
      },
    },
    MuiPaper: {
      styleOverrides: {
        root: {
          backgroundImage: 'none',
        },
      },
    },
    MuiFilledInput: {
      styleOverrides: {
        underline: {
          '&&&:before': {
            borderBottom: '1px solid #59595930', // input border color with some transparency
          },
          '&&:after': {
            borderBottom: '1px solid #59595930',
          },
        },
      },
    },
    MuiLink: {
      styleOverrides: {
        root: {
          textDecorationColor: '#a9ff6fff',
          '&:hover': {
            color: '#0f9f3aff',
            textDecorationColor: '#0f9f3aff',
          },
          '&:visited': {
            color: '#9023dfff',
            textDecorationColor: '#9023dfff',
          },
        },
      },
    },
    MuiListItemIcon: {
      styleOverrides: {
        root: {
          color: mainColor,
          minWidth: 32,
          fontSize: 24,
          '&:hover': {
            color: '#6F96FF', // primary.main
            cursor: 'pointer',
          },
        },
      },
    },
    MuiListItemText: {
      styleOverrides: {
        root: {
          color: '#FFFFFF',
          fontWeight: 'bold',
          textTransform: 'uppercase',
        },
        primary: {
          fontWeight: 'bold',
        },
      },
    },
    MuiButton: {
      styleOverrides: {
        endIcon: {
          marginLeft: '2px',
          marginRight: '2px',
          marginTop: '-2px',
        },
        startIcon: {
          marginLeft: '2px',
          marginRight: '2px',
          marginTop: '-2px',
        },
      },
    },
    MuiIconButton: {
      styleOverrides: {
        root: {
          padding: '4px',
          color: mainColor,
          '&:hover': {
            color: '#6F96FF',
            backgroundColor: '#6F96FF20',
          },
        },
      },
    },
    MuiOutlinedInput: {
      styleOverrides: {
        notchedOutline: {
          border: '1px solid #42464D', // input fill borderColor
        },
      },
    },
    MuiSelect: {
      styleOverrides: {
        icon: {
          color: '#6F96FF', //primary.main - dropdown arrow color
        },
      },
    },
    MuiTab: {
      styleOverrides: {
        root: {
          height: tabHeight,
          minHeight: tabHeight,
          minWidth: 144,
          borderRadius: 4,
          border: '1px solid #6F96FF',
          color: 'common.white',
          backgroundColor: '#3C59A2',
          fontSize: '14px',
          '&.Mui-selected': {
            border: '2px solid #293658',
            backgroundColor: '#293658',
            color: '#FFFFFFCC',
            '&:hover': {
              border: '2px solid #293658',
              backgroundColor: '#293658',
              color: '#FFFFFFCC',
              cursor: 'default',
            },
          },
          '&:hover': {
            border: '1px solid',
            borderColor: '#6F96FF',
            backgroundColor: '#8AA6D0',
            color: '#FFFFFF',
            cursor: 'pointer',
          },
        },
      },
    },
  },
});
