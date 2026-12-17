import pkg from "file-saver";

import React, {useCallback, useMemo, useState} from "react";

import {CloseRounded, UploadFileRounded} from "@mui/icons-material";

import {Divider, message, Modal, Select, Switch, Upload} from "antd";

import {RemoveScroll} from "react-remove-scroll";

import {useCloseAllModals} from "../../../hooks/useCloseAllModals";

import {useRipple} from "../../../hooks/useRipple";

import {formatBytes} from "../../../utilities/fileUtilities";

import {triggerHaptic, withSoftHaptic} from "../../../utilities/haptics";

import Addition from "../../content/Addition";

import modalStyles from "../../modals/Modal.module.scss";

import {
  AE_VERSION_SIGNATURES,
  AeMajorVersion,
  downgradeAegraphic,
  downgradeAep,
  downgradeAepx,
  downgradeMogrt,
  getVersionLabel,
  isAegraphicFormat,
  isAepxFormat,
  isMogrtFormat,
  parseAegraphicHeader,
  parseAepHeader,
  parseAepxHeader,
  ParsedAepInfo,
  parseMogrtHeader,
  SUPPORTED_TARGET_MAJORS,
} from "./aeDowngradeConfig";

import styles from "./Converter.module.scss";

const {saveAs} = pkg;

type FileFormatType = "aep" | "aet" | "aepx" | "mogrt" | "aegraphic";

const toVersionCode = (major: number, minor = 0): number => major * 100 + minor;

const AepDowngradeConverter: React.FC = () => {
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | undefined>();

  const [fileFormat, setFileFormat] = useState<FileFormatType>("aep");

  const [fileText, setFileText] = useState<string | undefined>();

  const [originalFileName, setOriginalFileName] = useState<string>("");

  const [originalFileSize, setOriginalFileSize] = useState<number | undefined>();

  const [parsedInfo, setParsedInfo] = useState<ParsedAepInfo | undefined>();

  const [targetVersion, setTargetVersion] = useState<AeMajorVersion | undefined>();

  const [shouldConvertExpressions, setShouldConvertExpressions] =
    useState<boolean>(false);

  const [isIssuesModalOpen, setIsIssuesModalOpen] = useState(false);

  const ripple = useRipple<HTMLButtonElement>();

  const isExtendScriptMandatory = Boolean(targetVersion && targetVersion <= 15);

  const shouldTranspileExpressions = isExtendScriptMandatory || shouldConvertExpressions;

  const sourceVersionCode =
    parsedInfo && parsedInfo.detectedMajor > 0
      ? toVersionCode(parsedInfo.detectedMajor, parsedInfo.detectedMinor ?? 99)
      : undefined;

  const targetVersionCode = targetVersion ? toVersionCode(targetVersion, 0) : undefined;

  const isFeatureAffected = (minMajor: number, minMinor = 0): boolean => {
    const featureCode = toVersionCode(minMajor, minMinor);

    if (sourceVersionCode !== undefined && featureCode > sourceVersionCode) {
      return false;
    }

    if (targetVersionCode !== undefined && targetVersionCode >= featureCode) {
      return false;
    }

    return true;
  };

  const hasVisibleItem = (...versions: [number, number][]): boolean =>
    versions.some(([major, minor]) => isFeatureAffected(major, minor));

  const openIssuesModal = () => {
    triggerHaptic("selection");
    setIsIssuesModalOpen(true);
  };

  const closeIssuesModal = useCallback(() => {
    setIsIssuesModalOpen(false);
  }, []);

  useCloseAllModals(closeIssuesModal);

  const targetVersionOptions = useMemo(() => {
    if (!parsedInfo || parsedInfo.detectedMajor <= 0) {
      return [];
    }

    return SUPPORTED_TARGET_MAJORS.filter(
      (version) => version < parsedInfo.detectedMajor
    ).map((version) => ({
      label: getVersionLabel(version),
      value: version,
    }));
  }, [parsedInfo]);

  const canHandleFileUpload = async (file: File): Promise<boolean> => {
    try {
      const lowerName = file.name.toLowerCase();

      const isXmlExtension = lowerName.endsWith(".aepx");

      const isMogrtExtension = lowerName.endsWith(".mogrt");

      const isAegraphicExtension = lowerName.endsWith(".aegraphic");

      const isAetExtension = lowerName.endsWith(".aet");

      let parseResult: ParsedAepInfo;

      let buffer: ArrayBuffer | undefined;

      let textContent: string | undefined;

      let detectedFormat: FileFormatType;

      if (isXmlExtension) {
        detectedFormat = "aepx";
        textContent = await file.text();
        parseResult = parseAepxHeader(textContent);
      } else if (isMogrtExtension) {
        detectedFormat = "mogrt";
        buffer = await file.arrayBuffer();
        parseResult = parseMogrtHeader(new Uint8Array(buffer));
      } else if (isAegraphicExtension) {
        detectedFormat = "aegraphic";
        buffer = await file.arrayBuffer();
        parseResult = parseAegraphicHeader(new Uint8Array(buffer));
      } else if (isAetExtension) {
        detectedFormat = "aet";
        buffer = await file.arrayBuffer();
        parseResult = parseAepHeader(new Uint8Array(buffer));
      } else {
        buffer = await file.arrayBuffer();

        const bytes = new Uint8Array(buffer);

        if (isAepxFormat(bytes)) {
          detectedFormat = "aepx";
          textContent = new TextDecoder().decode(bytes);
          parseResult = parseAepxHeader(textContent);
        } else if (isMogrtFormat(file.name, bytes)) {
          detectedFormat = "mogrt";
          parseResult = parseMogrtHeader(bytes);
        } else if (isAegraphicFormat(file.name, bytes)) {
          detectedFormat = "aegraphic";
          parseResult = parseAegraphicHeader(bytes);
        } else {
          detectedFormat = "aep";
          parseResult = parseAepHeader(bytes);
        }
      }

      if (parseResult.errorMessage || parseResult.detectedMajor <= 0) {
        message.error(
          parseResult.errorMessage || "Не удалось определить версию проекта!"
        );

        return false;
      }

      setFileFormat(detectedFormat);
      setFileText(textContent);
      setFileBuffer(buffer);
      setOriginalFileName(file.name);
      setOriginalFileSize(file.size);
      setParsedInfo(parseResult);

      const availableTarget = SUPPORTED_TARGET_MAJORS.find(
        (version) => version < parseResult.detectedMajor
      );

      setTargetVersion(availableTarget);

      message.success(
        `Определена версия: Adobe After Effects ${parseResult.displayVersion} (${parseResult.yearLabel})`
      );
    } catch (error) {
      console.error("Ошибка при чтении файла проекта:", error);
      message.error("Не удалось прочитать файл!");
    }

    return false;
  };

  const handleVersionChange = (value: AeMajorVersion) => {
    triggerHaptic("selection");
    setTargetVersion(value);
  };

  const handleDownload = withSoftHaptic(() => {
    if (!targetVersion || (!fileBuffer && !fileText)) {
      return;
    }

    const signature = AE_VERSION_SIGNATURES[targetVersion];

    if (!signature) {
      message.error("Сигнатура для выбранной версии не найдена!");

      return;
    }

    const baseName = originalFileName
      .replaceAll(/ \([^)]*\)/g, "")
      .replace(/\.(?:aepx|aep|aet|mogrt|aegraphic)$/i, "");

    const convertedSuffix = ` (${targetVersion}.x)`;

    const isUserMac =
      typeof navigator !== "undefined" &&
      /Mac|iPhone|iPad|iPod/i.test(navigator.userAgent);

    if (fileFormat === "aepx" && fileText) {
      const modifiedXml = downgradeAepx(
        fileText,
        targetVersion,
        isUserMac,
        shouldTranspileExpressions
      );

      const blob = new Blob([modifiedXml], {
        type: "application/xml;charset=utf-8",
      });

      saveAs(blob, `${baseName}${convertedSuffix}.aepx`);
      message.success("Файл успешно преобразован!");

      return;
    }

    if (!fileBuffer) {
      return;
    }

    const sourceBytes = new Uint8Array(fileBuffer);

    if (fileFormat === "mogrt") {
      const modifiedBytes = downgradeMogrt(
        sourceBytes,
        targetVersion,
        isUserMac,
        shouldTranspileExpressions
      );

      const blob = new Blob([new Uint8Array(modifiedBytes)], {
        type: "application/octet-stream",
      });

      saveAs(blob, `${baseName}${convertedSuffix}.mogrt`);
      message.success("Шаблон MOGRT успешно преобразован!");

      return;
    }

    if (fileFormat === "aegraphic") {
      const modifiedBytes = downgradeAegraphic(
        sourceBytes,
        targetVersion,
        isUserMac,
        shouldTranspileExpressions
      );

      const originalExtension = originalFileName.slice(originalFileName.lastIndexOf("."));

      const blob = new Blob([new Uint8Array(modifiedBytes)], {
        type: "application/octet-stream",
      });

      saveAs(blob, `${baseName}${convertedSuffix}${originalExtension}`);
      message.success("Файл графики успешно преобразован!");

      return;
    }

    const modifiedBytes = downgradeAep(
      sourceBytes,
      targetVersion,
      isUserMac,
      shouldTranspileExpressions
    );

    const blob = new Blob([new Uint8Array(modifiedBytes)], {
      type: "application/octet-stream",
    });

    const extension = fileFormat === "aet" ? ".aet" : ".aep";

    saveAs(blob, `${baseName}${convertedSuffix}${extension}`);
    message.success("Файл успешно преобразован!");
  });

  const handleReset = withSoftHaptic(() => {
    setFileBuffer(undefined);
    setFileFormat("aep");
    setFileText(undefined);
    setOriginalFileName("");
    setOriginalFileSize(undefined);
    setParsedInfo(undefined);
    setTargetVersion(undefined);
    setShouldConvertExpressions(false);
    setIsIssuesModalOpen(false);
  });

  const downloadButtonLabel = useMemo(() => {
    switch (fileFormat) {
      case "mogrt": {
        return "Скачать преобразованный MOGRT";
      }

      case "aegraphic": {
        return "Скачать преобразованный AEGRAPHIC";
      }

      case "aet": {
        return "Скачать преобразованный AET";
      }

      case "aepx": {
        return "Скачать преобразованный AEPX";
      }

      default: {
        return "Скачать преобразованный AEP";
      }
    }
  }, [fileFormat]);

  return (
    <>
      <div className={styles["converter"]}>
        <div onMouseDown={() => triggerHaptic("selection")}>
          <Upload.Dragger
            accept=".aep,.aet,.aepx,.mogrt,.aegraphic"
            beforeUpload={canHandleFileUpload}
            className={styles["converter-dragger"]}
            name="file"
            showUploadList={false}
          >
            <div className={styles["converter-dragger-content"]}>
              <UploadFileRounded />
              <span className={styles["converter-dragger-text"]}>
                Перетащите файл формата AEP, AET, AEPX, AEGRAPHIC или MOGRT в это поле или
                нажмите для выбора файла
              </span>
            </div>
          </Upload.Dragger>
        </div>
        <p className={styles["converter-info-text"]}>
          Конвертация происходит локально на вашем устройстве, качественный результат не
          гарантируется.
          {parsedInfo && (
            <>
              <br />
              Файл: <b>{originalFileName}</b>
              {originalFileSize ? ` (${formatBytes(originalFileSize)})` : ""} — версия{" "}
              <b>
                Adobe After Effects {parsedInfo.displayVersion} ({parsedInfo.yearLabel})
              </b>
              {targetVersionOptions.length === 0 && (
                <>
                  <br />
                  Дальнейшее понижение версии недоступно: компонент поддерживает
                  конвертацию проектов только до версии 15.X (CC 2018).
                </>
              )}
            </>
          )}
        </p>
        {parsedInfo && targetVersionOptions.length > 0 && (
          <div className={styles["converter-target-select"]}>
            <div className={styles["converter-target-select-header"]}>
              <span className={styles["converter-target-select-title"]}>
                Целевая версия проекта
              </span>
            </div>
            <Select
              className={styles["converter-target-select-control"]}
              options={targetVersionOptions}
              value={targetVersion}
              onChange={handleVersionChange}
            />
          </div>
        )}
        {parsedInfo && targetVersionOptions.length > 0 && (
          <div className={styles["converter-precision"]}>
            <div className={styles["converter-precision-header"]}>
              <span className={styles["converter-precision-title"]}>
                Конвертировать выражения в Legacy ExtendScript (ES3)
              </span>
            </div>
            <div className={styles["converter-precision-controls"]}>
              <Switch
                checked={shouldTranspileExpressions}
                disabled={isExtendScriptMandatory}
                onChange={(checked) => {
                  triggerHaptic("selection");
                  setShouldConvertExpressions(checked);
                }}
              />
            </div>
          </div>
        )}
        {parsedInfo && (
          <div className={modalStyles["modal-controls-group"]}>
            <button
              className={`${modalStyles["modal-controls-option"]} ${styles["converter-reset-desaturated"]}`}
              onClick={handleReset}
              onMouseDown={ripple.onMouseDown}
            >
              Сбросить
            </button>
            {targetVersion && (
              <button
                className={`${modalStyles["modal-controls-option"]} ${styles["converter-button-action"]}`}
                onClick={handleDownload}
                onMouseDown={ripple.onMouseDown}
              >
                {downloadButtonLabel}
              </button>
            )}
          </div>
        )}
        <Modal
          centered
          destroyOnHidden
          closeIcon={false}
          footer={<></>}
          open={isIssuesModalOpen}
          width={580}
          onCancel={closeIssuesModal}
        >
          <RemoveScroll enabled={isIssuesModalOpen}>
            <div className={modalStyles["modal"]}>
              <div className={modalStyles["modal-header"]}>
                <div className={modalStyles["modal-header-title"]}>
                  Возможные проблемы совместимости
                </div>
                <button
                  className={modalStyles["modal-header-button"]}
                  onClick={closeIssuesModal}
                  onMouseDown={ripple.onMouseDown}
                >
                  <CloseRounded />
                </button>
              </div>
              <div className={modalStyles["modal-content"]}>
                <Addition type="warning">
                  <ul>
                    <li>
                      Данный список возможных проблем сгенерирован на основе{" "}
                      <a href="https://helpx.adobe.com/after-effects/using/whats-new.html">
                        патч-ноутов
                      </a>{" "}
                      релизов <mark className="app">Adobe After Effects</mark> и может
                      содержать неточности.{" "}
                      <em className="article-note-muted">
                        Ибо у меня нет желания досканально проверять каждую фичу после
                        понижении версии.
                      </em>
                    </li>
                    <li>
                      Конвертация затрагивает структуру проекта, но функционал сторонних
                      эффектов по типу <mark className="plugin">Trapcode</mark>,{" "}
                      <mark className="plugin">Boris FX Sapphire</mark> или{" "}
                      <mark className="plugin">VideoCopilot Element 3D</mark> не
                      затрагивается. Чтобы эффекты корректно работали, в целевой старой
                      версии должны быть установлены совместимые сборки этих же плагинов.
                      При этом не гарантируется, что эффекты или параметры из новых версий
                      плагинов будут работать корректно со старыми.
                    </li>
                    <li>
                      Функции, добавленные в новых версиях программы, игнорируются старой
                      версией, а при откате через несколько поколений суммируются
                      ограничения всех промежуточных релизов. После конвертации тщательно
                      проверяйте композиции вручную.
                    </li>
                  </ul>
                </Addition>
                {hasVisibleItem([27, 0]) && (
                  <>
                    <Divider>27.X (2027)</Divider>
                    <ul>
                      <li>
                        Назначение обычных слоёв в качестве материалов через{" "}
                        <mark className="select">«Use layers as material sources»</mark>{" "}
                        <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-materials/use-layers-as-material-sources.html">
                          появилось
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже такие привязки
                        сбросятся.
                      </li>
                      <li>
                        Применение материалов и текстур{" "}
                        <mark className="file">SBSAR</mark> к трёхмерному тексту и шейпам{" "}
                        <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-materials/apply-materials-to-3d-text-and-shapes.html">
                          появилось
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже такие привязки
                        сбросятся.
                      </li>
                      <li>
                        Эффект <mark className="plugin">Contour Paint</mark>{" "}
                        <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/list-of-effects/stylize-effects.html#contour-paint">
                          появился
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже он выдаст{" "}
                        <mark className="warning">«Missing Effect»</mark>.
                      </li>
                      <li>
                        Аудиоэффект <mark className="plugin">De-esser</mark>{" "}
                        <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/list-of-effects/audio-effects.html#de-esser">
                          появился
                        </a>{" "}
                        в <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже он выдаст{" "}
                        <mark className="warning">«Missing Effect»</mark>.
                      </li>
                      <li>
                        Поддержка выражений для параметра{" "}
                        <mark className="select">«Displacement Intensity»</mark> на
                        примитивных фигурах добавлена в{" "}
                        <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже такие
                        выражения вызовут ошибку.
                      </li>
                      <li>
                        Выбор уровня сжатия <mark className="file">PNG</mark> в{" "}
                        <mark className="select">«Output Module»</mark> появился в{" "}
                        <mark className="version">27.0 (2027)</mark>. В{" "}
                        <mark className="version">26.5 (2026)</mark> и ниже этот параметр
                        сбросится к стандартному значению.
                      </li>
                    </ul>
                  </>
                )}
                {hasVisibleItem([26, 5], [26, 3], [26, 2], [26, 0]) && (
                  <>
                    <Divider>26.X (2026)</Divider>
                    <ul>
                      {isFeatureAffected(26, 5) && (
                        <>
                          <li>
                            Конфигурации{" "}
                            <mark className="color-space">ACES 2.0 CG v4.0</mark> и{" "}
                            <mark className="color-space">ACES 2.0 Studio v4.0</mark> на
                            базе <mark className="plugin">OpenColorIO 2.5.1</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/adjust-colors/opencolorio-and-aces-color-management/opencolorio-aces-color-management.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже управление
                            цветом выдаст ошибку <mark className="plugin">OCIO</mark>,
                            исказив экспозицию с оттенками.
                          </li>
                          <li>
                            Направляющие с процентным позиционированием, привязкой к краям
                            и собственными цветами{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/view-and-preview/preview-video-and-audio/guide-creation-and-management.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже такие
                            настройки не сохраняются.
                          </li>
                          <li>
                            Цветовые метки эффектов в панели{" "}
                            <mark className="select">«Effect Controls»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/effects-and-animation-presets/effects-animation-presets-overview.html#color-labels">
                              добавлены
                            </a>{" "}
                            в <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже сбросятся
                            к стандартному серому виду.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 3) && (
                        <>
                          <li>
                            Возможность включения глубины резкости в{" "}
                            <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-3d-scene-depth-data/enable-in_engine-depth-of-field-in-advanced-3d.html">
                              появилась
                            </a>{" "}
                            в <mark className="version">26.3 (2026)</mark>. В{" "}
                            <mark className="version">26.2 (2026)</mark> и ниже боке
                            пропадёт.
                          </li>
                          <li>
                            Эффект <mark className="plugin">Curl Noise</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/list-of-effects/noise-grain-effects.html#curl-noise">
                              появился
                            </a>{" "}
                            в <mark className="version">26.3 (2026)</mark>. В{" "}
                            <mark className="version">26.2 (2026)</mark> и ниже он выдаст{" "}
                            <mark className="warning">«Missing Effect»</mark>.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 2) && (
                        <>
                          <li>
                            Инструмент <mark className="select">«Object Matte»</mark> для
                            быстрого ротоскопирования объекта{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/object-matte.html">
                              добавлен
                            </a>{" "}
                            в <mark className="version">26.2 (2026)</mark>, а его дисковый
                            кэш — в <mark className="version">26.5 (2026)</mark>. В{" "}
                            <mark className="version">26.3 (2026)</mark> и ниже кэш не
                            прочитается, а в <mark className="version">26.0 (2026)</mark>{" "}
                            и ниже инструмент пропадёт вместе с его результатом, если
                            предварительно не нажать{" "}
                            <mark className="select">«Freeze»</mark>.
                          </li>
                          <li>
                            Карта смещения для материалов{" "}
                            <mark className="file">SBSAR</mark> на примитивных фигурах{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-materials/apply-substance-3d-materials.html">
                              появилась
                            </a>{" "}
                            в <mark className="version">26.2 (2026)</mark>. В{" "}
                            <mark className="version">26.0 (2026)</mark> рельеф
                            отключится.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(26, 0) && (
                        <>
                          <li>
                            Примитивные фигуры по типу куба, сферы и конуса{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/create-parametric-meshes/working-with-parametric-meshes.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они не
                            откроются.
                          </li>
                          <li>
                            Материалы <mark className="term">Substance 3D</mark> формата{" "}
                            <mark className="file">SBSAR</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-materials/apply-substance-3d-materials.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они не
                            откроются.
                          </li>
                          <li>
                            Тени от источников света{" "}
                            <mark className="select">«Spot»</mark> и{" "}
                            <mark className="select">«Parallel»</mark> в{" "}
                            <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/cast-and-accept-shadows/enable-lights-to-cast-shadows.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В версиях{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они
                            работать не будут.
                          </li>
                          <li>
                            Анимация вариативных шрифтов{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/variable-font-axes/work-with-variable-font-axes/working-with-variable-font-axes.html">
                              появилась
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже шрифт
                            сбросится на статическое начертание по умолчанию.
                          </li>
                          <li>
                            Импорт <mark className="file">SVG</mark> как шейпов{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/import-files/import-svg-files/import-svg-files.html">
                              появился
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>, а как футажа —
                            в <mark className="version">26.2 (2026)</mark>. В{" "}
                            <mark className="version">26.0 (2026)</mark> файлы{" "}
                            <mark className="file">SVG</mark> работают только как
                            шейп-слои, а в <mark className="version">25.X (2025)</mark> и
                            ниже не откроются вовсе.
                          </li>
                          <li>
                            Свойства масштаба и поворота градиентных заливок и обводок на
                            шейп-слоях, включая градиенты из{" "}
                            <mark className="file">AI</mark>,{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/drawing-painting-and-paths/shapes-and-shape-attributes/creating-shapes-masks.html#convert-Illustrator-layers-to-shape-layers">
                              добавлены
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В версиях{" "}
                            <mark className="version">25.X (2025)</mark> и ниже эти
                            настройки потеряются.
                          </li>
                          <li>
                            Нативный эффект <mark className="plugin">Unmult</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/work-with-keying-effects/keying-effects.html#unmult">
                              появился
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже он покажет{" "}
                            <mark className="warning">«Missing Effect»</mark>.
                          </li>
                          <li>
                            Аудиоэффекты <mark className="plugin">Distortion</mark>,{" "}
                            <mark className="plugin">Compressor</mark> и{" "}
                            <mark className="plugin">Gate</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/list-of-effects/audio-effects.html">
                              появились
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они
                            покажут <mark className="warning">«Missing Effect»</mark>.
                          </li>
                          <li>
                            Новые методы выражений{" "}
                            <mark className="code">Property.previousKey()</mark>,{" "}
                            <mark className="code">Property.nextKey()</mark>, свойства{" "}
                            <mark className="code">Dropdown Menu.items</mark>,{" "}
                            <mark className="code">.text</mark>,{" "}
                            <mark className="code">.textAtTime()</mark> и{" "}
                            <mark className="code">fontAxis</mark> на текстовых аниматорах
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-expressions/expression-language-reference/expression-language-reference.html#dropdown-menu-attributes">
                              добавлены
                            </a>{" "}
                            в <mark className="version">26.0 (2026)</mark>. В{" "}
                            <mark className="version">25.X (2025)</mark> и ниже они
                            вызовут ошибку выполнения.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([25, 4], [25, 2], [25, 1], [25, 0]) && (
                  <>
                    <Divider>25.X (2025)</Divider>
                    <ul>
                      {isFeatureAffected(25, 4) && (
                        <li>
                          Поддержка метаданных <mark className="term">CICP</mark>{" "}
                          <a href="https://helpx.adobe.com/after-effects/desktop/adjust-colors/hdr-import-and-export/hdr-import-and-export.html#cicp">
                            появилась
                          </a>{" "}
                          в <mark className="version">25.4 (2025)</mark>. В более ранних
                          версиях такие файлы могут интерпретироваться с другим цветовым
                          профилем или сдвигом гаммы.
                        </li>
                      )}
                      {isFeatureAffected(25, 2) && (
                        <>
                          <li>
                            Нативный импорт моделей <mark className="file">FBX</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/import-files/import-and-add-3d-models/import-3d-model.html#Import-models-to-project">
                              добавлен
                            </a>{" "}
                            в <mark className="version">25.2 (2025)</mark>. В{" "}
                            <mark className="version">25.1 (2025)</mark> и ниже такие
                            файлы уйдут в{" "}
                            <mark className="warning">«File are missing»</mark>. При этом
                            слои, созданные командой{" "}
                            <mark className="select">«Create 3D Layer Instance»</mark>,
                            продолжат работать, так как используют обычные слои и старые
                            эффекты.
                          </li>
                          <li>
                            Анимированные{" "}
                            <mark className="select">«Environment Lights»</mark> из видео
                            и прекомпозиций{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/create-realistic-reflections-and-ambient-lighting/animated-environment-lights.html">
                              появились
                            </a>{" "}
                            в <mark className="version">25.2 (2025)</mark>. В{" "}
                            <mark className="version">25.1 (2025)</mark> и ниже такие
                            источники света перестанут работать, но слои от команды{" "}
                            <mark className="select">«Control Light with Camera»</mark>{" "}
                            сохранятся.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(25, 1) && (
                        <>
                          <li>
                            Переключатель <mark className="select">«Accepts Lights»</mark>{" "}
                            в <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/create-realistic-reflections-and-ambient-lighting/image-based-lighting.html">
                              появился
                            </a>{" "}
                            в <mark className="version">25.1 (2025)</mark>. В{" "}
                            <mark className="version">25.0 (2025)</mark> и ниже слои с
                            выключенным <mark className="select">«Accepts Lights»</mark>{" "}
                            всё равно будут освещаться светом сцены.
                          </li>
                          <li>
                            Сцены <mark className="app">Cinema 4D 2025</mark> из{" "}
                            <mark className="version">25.1 (2025)</mark> могут не
                            открыться или отобразиться с ошибками в старом встроенном{" "}
                            <mark className="plugin">Cineware</mark>.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(25, 0) && (
                        <>
                          <li>
                            Посимвольная стилизация текста и новые атрибуты абзацев в
                            выражениях — <mark className="code">isPointText</mark>,{" "}
                            <mark className="code">isParagraphText</mark>,{" "}
                            <mark className="code">isHorizontalText</mark>,{" "}
                            <mark className="code">isVerticalText</mark>,{" "}
                            <mark className="code">replaceText()</mark>,{" "}
                            <mark className="code">justification</mark>,{" "}
                            <mark className="code">firstLineIndent</mark>,{" "}
                            <mark className="code">leftMargin</mark>,{" "}
                            <mark className="code">rightMargin</mark>,{" "}
                            <mark className="code">tsume</mark> и{" "}
                            <mark className="code">lineJoin</mark> —{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-expressions/expressions-to-edit-and-access-text-properties/expressions-text-properties.html">
                              добавлены
                            </a>{" "}
                            в <mark className="version">25.0 (2025)</mark>. В{" "}
                            <mark className="version">24.X (2024)</mark> и ниже все они
                            вызовут ошибку выполнения выражений.
                          </li>
                          <li>
                            Скрытие зависимых файлов <mark className="file">MTL</mark>,{" "}
                            <mark className="file">BIN</mark>,{" "}
                            <mark className="file">MDL</mark> и папок текстур в панели{" "}
                            <mark className="select">«Project»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/import-files/import-and-add-3d-models/import-3d-model.html#decluttered-import">
                              появилось
                            </a>{" "}
                            в <mark className="version">25.0 (2025)</mark>. В версиях{" "}
                            <mark className="version">24.X (2024)</mark> и ниже эти файлы
                            отобразятся отдельным списком, а при даунгрейде ссылки на
                            текстуры моделей могут потеряться.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([24, 5], [24, 2], [24, 1], [24, 0]) && (
                  <>
                    <Divider>24.X (2024)</Divider>
                    <ul>
                      {isFeatureAffected(24, 5) && (
                        <>
                          <li>
                            Вшитые в трёхмерные модели анимации с настройками{" "}
                            <mark className="select">«Animation Options»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/animate-embedded-3d-model/embedded-3d-model-animations.html">
                              появились
                            </a>{" "}
                            в <mark className="version">24.5 (2024)</mark>. В{" "}
                            <mark className="version">24.4 (2024)</mark> и ниже они не
                            поддерживаются и будут проигнорированы.
                          </li>
                          <li>
                            Слои <mark className="term">Shadow Catcher</mark> в{" "}
                            <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/cast-and-accept-shadows/shadow-catchers.html">
                              появились
                            </a>{" "}
                            в <mark className="version">24.5 (2024)</mark>. В{" "}
                            <mark className="version">24.4 (2024)</mark> и ниже они будут
                            проигнорированы.
                          </li>
                          <li>
                            Данные глубины <mark className="term">Depth Data</mark> из{" "}
                            <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/work-with-3d-scene-depth-data/3d-depth-data-extraction.html">
                              появились
                            </a>{" "}
                            в <mark className="version">24.5 (2024)</mark>. В{" "}
                            <mark className="version">24.4 (2024)</mark> и ниже они не
                            поддерживаются.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(24, 2) && (
                        <>
                          <li>
                            Нативный импорт <mark className="file">OBJ</mark> с
                            материалами <mark className="file">MTL</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/import-files/import-and-add-3d-models/import-3d-model.html">
                              добавлен
                            </a>{" "}
                            в <mark className="version">24.2 (2024)</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже такие
                            модели не откроются.
                          </li>
                          <li>
                            Карты окружения <mark className="file">EXR</mark> для{" "}
                            <mark className="select">«Environment Lights»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/create-realistic-reflections-and-ambient-lighting/image-based-lighting.html">
                              появились
                            </a>{" "}
                            в <mark className="version">24.2 (2024)</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже они
                            работать не будут.
                          </li>
                          <li>
                            Параметры <mark className="select">«Casts Shadows»</mark> и{" "}
                            <mark className="select">«Accepts Shadows»</mark> в{" "}
                            <mark className="plugin">Advanced 3D</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-3d-composition/cast-and-accept-shadows/cast-and-accept-shadows.html">
                              добавлены
                            </a>{" "}
                            в <mark className="version">24.2 (2024)</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже они будут
                            проигнорированы.
                          </li>
                          <li>
                            Параметр <mark className="select">«Displacement»</mark> в
                            эффекте <mark className="plugin">CC Ball Action</mark>{" "}
                            появился в <mark className="version">24.2 (2024)</mark>. В{" "}
                            <mark className="version">24.1 (2024)</mark> и ниже он будет
                            проигнорирован.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(24, 1) && (
                        <>
                          <li>
                            Движок <mark className="plugin">Advanced 3D</mark> и материалы{" "}
                            <mark className="term">Adobe Standard Material</mark>{" "}
                            появились в <mark className="version">24.1 (2024)</mark>. В
                            версиях <mark className="version">24.0 (2024)</mark> и ниже
                            композиции переключатся на{" "}
                            <mark className="select">«Classic 3D»</mark>, а PBR-материалы
                            отключатся.
                          </li>
                          <li>
                            Нативный импорт трёхмерных моделей{" "}
                            <mark className="file">GLTF</mark> и{" "}
                            <mark className="file">GLB</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/import-files/import-and-add-3d-models/import-3d-model.html">
                              появился
                            </a>{" "}
                            в <mark className="version">24.1 (2024)</mark>. В версиях{" "}
                            <mark className="version">24.0 (2024)</mark> и ниже такие
                            файлы не откроются и не будут рендериться.
                          </li>
                          <li>
                            Источники освещения{" "}
                            <mark className="select">«Environment Lights»</mark> на основе
                            карт <mark className="file">HDR</mark> появились в{" "}
                            <mark className="version">24.1 (2024)</mark>. В версиях{" "}
                            <mark className="version">24.0 (2024)</mark> и ниже они
                            работать не будут.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(24, 0) && (
                        <>
                          <li>
                            <mark className="plugin">Roto Brush</mark>{" "}
                            <mark className="version">3.0</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/roto-brush-refine-matte.html#Workflow">
                              появился
                            </a>{" "}
                            в <mark className="version">24.0 (2024)</mark>. Если не
                            использовать <mark className="select">«Freeze»</mark> заранее,
                            в <mark className="version">23.X (2023)</mark> и ниже маска
                            слетит или может потребовать пересчёта старым алгоритмом.
                          </li>
                          <li>
                            Эффекты{" "}
                            <mark className="plugin">OpenColorIO Look Transform</mark> и{" "}
                            <mark className="plugin">CDL Transform</mark> добавлены в{" "}
                            <mark className="version">24.0 (2024)</mark>. В{" "}
                            <mark className="version">23.X (2023)</mark> и ниже они
                            выдадут <mark className="warning">«Missing Effect»</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([23, 2], [23, 0]) && (
                  <>
                    <Divider>23.X (2023)</Divider>
                    <ul>
                      {isFeatureAffected(23, 2) && (
                        <>
                          <li>
                            Менеджмент цвета{" "}
                            <mark className="color-space">OpenColorIO</mark> и рабочие
                            пространства <mark className="color-space">ACES</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/adjust-colors/opencolorio-and-aces-color-management/opencolorio-aces-color-management.html">
                              появились
                            </a>{" "}
                            в <mark className="version">23.2 (2023)</mark>. При откате в{" "}
                            <mark className="version">23.1 (2023)</mark> и ниже проект
                            сбросится на классическую модель{" "}
                            <mark className="color-space">Adobe Color Management</mark>,
                            из-за чего цвета, контраст и гамма в композициях исказятся.
                          </li>
                          <li>
                            Эффекты{" "}
                            <mark className="plugin">OCIO Color Space Transform</mark>,{" "}
                            <mark className="plugin">OCIO Display Transform</mark> и{" "}
                            <mark className="plugin">OCIO File Transform</mark> также
                            появились в <mark className="version">23.2 (2023)</mark>. В{" "}
                            <mark className="version">23.1 (2023)</mark> и ниже они
                            покажут <mark className="warning">«Missing Effect»</mark>.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(23, 0) && (
                        <>
                          <li>
                            Возможность выбирать произвольный слой подложкой{" "}
                            <mark className="select">«Track Matte»</mark> сразу для
                            нескольких слоёв{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-transparency-and-compositing/work-with-track-mattes-and-traveling-mattes/track-mattes-and-traveling-mattes.html">
                              появилась
                            </a>{" "}
                            в <mark className="version">23.0 (2023)</mark>. В{" "}
                            <mark className="version">22.X (2022)</mark> и старше маска
                            обязана стоять строго над целевым слоем — без перестановки и
                            дублирования связь сбросится в{" "}
                            <mark className="select">«No Matte»</mark>, а при ручной
                            перестройке стека могут сбиться выражения с привязкой к
                            индексу слоя.
                          </li>
                          <li>
                            Встроенный экспорт в <mark className="file">MP4</mark> из{" "}
                            <mark className="select">«Render Queue»</mark> появился в{" "}
                            <mark className="version">23.0 (2023)</mark>. При открытии
                            проекта в более старых версиях шаблоны вывода с кодеком{" "}
                            <mark className="video">H.264</mark> сбросятся в{" "}
                            <mark className="video">AVI (Uncompressed)</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([22, 6], [22, 1], [22, 0]) && (
                  <>
                    <Divider>22.X (2022)</Divider>
                    <ul>
                      {isFeatureAffected(22, 6) && (
                        <li>
                          Индивидуальные цветовые метки ключевых кадров появились в{" "}
                          <mark className="version">22.6 (2022)</mark>. В{" "}
                          <mark className="version">22.5 (2022)</mark> и ниже все ключи на
                          таймлайне станут стандартными однотонными ромбами.
                        </li>
                      )}
                      {isFeatureAffected(22, 1) && (
                        <li>
                          Текстовый движок{" "}
                          <mark className="plugin">Universal Text Engine</mark>{" "}
                          <a href="https://helpx.adobe.com/after-effects/desktop/add-text/create-and-edit-text-layers/creating-editing-text-layers.html#expanded_text_support">
                            вышел
                          </a>{" "}
                          в <mark className="version">22.1.1 (2021)</mark>. В{" "}
                          <mark className="version">22.0 (2022)</mark>,{" "}
                          <mark className="version">18.X (2021)</mark> и ниже сложная
                          вёрстка, смешанные языки и письмо справа налево могут сдвинуть
                          переносы строк или разорвать лигатуры.
                        </li>
                      )}
                      {isFeatureAffected(22, 0) && (
                        <>
                          <li>
                            Тетраэдрическая интерполяция <mark className="term">LUT</mark>{" "}
                            добавлена в <mark className="version">22.0 (2022)</mark>. В{" "}
                            <mark className="version">18.X (2021)</mark> и ниже таблицы
                            цветов интерполируются трилинейно с небольшим сдвигом в тенях
                            и светах.
                          </li>
                          <li>
                            Аппаратное декодирование <mark className="video">HEVC</mark> в{" "}
                            <mark className="codec-param">10-bit 4:2:2</mark> появилось в{" "}
                            <mark className="version">22.0 (2022)</mark> — в более ранних
                            версиях такие файлы могут тормозить или сыпать артефактами.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([18, 0]) && (
                  <>
                    <Divider>18.X (2021)</Divider>
                    <ul>
                      <li>
                        Слоты <mark className="select">«Media Replacement»</mark> для
                        подстановки картинок и видео в{" "}
                        <mark className="select">«Essential Properties»</mark> и шаблонах{" "}
                        <mark className="file">MOGRT</mark>{" "}
                        <a href="https://helpx.adobe.com/after-effects/desktop/motion-graphics/work-with-motion-graphics-templates/replace-media-motion-graphics-templates.html">
                          появились
                        </a>{" "}
                        в <mark className="version">18.0 (2021)</mark>. В версиях ниже
                        медиа-плейсхолдеры пропадут и перестанут работать.
                      </li>
                    </ul>
                  </>
                )}
                {hasVisibleItem([17, 5], [17, 1], [17, 0]) && (
                  <>
                    <Divider>17.X (2020)</Divider>
                    <ul>
                      {isFeatureAffected(17, 5) && (
                        <li>
                          <mark className="plugin">Roto Brush</mark>{" "}
                          <mark className="version">2.0</mark>{" "}
                          <a href="https://helpx.adobe.com/after-effects/desktop/roto-brush-and-refine-matte/roto-brush/roto-brush-refine-matte.html#WhatsnewinRotoBrush2">
                            появился
                          </a>{" "}
                          в <mark className="version">17.5 (2020)</mark>. В{" "}
                          <mark className="version">17.1 (2020)</mark> и ниже работает
                          только первая версия инструмента, поэтому ротоскоп без{" "}
                          <mark className="select">«Freeze»</mark> сломается.
                        </li>
                      )}
                      {isFeatureAffected(17, 1) && (
                        <>
                          <li>
                            Параметры сужения <mark className="select">«Taper»</mark> и{" "}
                            <mark className="select">«Wave»</mark> на обводках шейпов{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/drawing-painting-and-paths/taper-shape-strokes/taper-shape-strokes.html#controls">
                              добавлены
                            </a>{" "}
                            в <mark className="version">17.1 (2020)</mark>. В более ранних
                            релизах контуры превратятся в обычные линии постоянной
                            толщины.
                          </li>
                          <li>
                            Импорт исходников{" "}
                            <mark className="codec-param">ProRes RAW</mark> появился в{" "}
                            <mark className="version">17.1 (2020)</mark> — в более ранних
                            версиях такие файлы не откроются.
                          </li>
                          <li>
                            Поддержка глубины цвета{" "}
                            <mark className="codec-param">32-bpc</mark> в эффекте{" "}
                            <mark className="plugin">Set Channels</mark> добавлена в{" "}
                            <mark className="version">17.1 (2020)</mark>, поэтому в{" "}
                            <mark className="version">17.0 (2020)</mark> и ниже яркость в
                            режиме <mark className="color-param">HDR</mark> обрежется.
                          </li>
                        </>
                      )}
                      {isFeatureAffected(17, 0) && (
                        <>
                          <li>
                            Объект <mark className="code">style</mark> у{" "}
                            <mark className="select">«Source Text»</mark> появился в{" "}
                            <mark className="version">17.0 (2020)</mark>. В{" "}
                            <mark className="version">16.X (CC 2019)</mark> и{" "}
                            <mark className="version">15.X (CC 2018)</mark> вызовы вроде{" "}
                            <mark className="code">style.setFont()</mark> выдадут ошибку.
                          </li>
                          <li>
                            Контроллер{" "}
                            <mark className="select">«Dropdown Menu Control»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/motion-graphics/expressions-to-create-dropdown-lists/create_dropdowns_using_expressions.html">
                              появился
                            </a>{" "}
                            в <mark className="version">17.0 (2020)</mark>. В более старых
                            версиях отобразится как{" "}
                            <mark className="warning">«Missing Effect»</mark>.
                          </li>
                          <li>
                            Ноды и проекты <mark className="app">Cinema 4D Lite R21</mark>{" "}
                            из <mark className="version">17.0 (2020)</mark> могут
                            конфликтовать со старой версией{" "}
                            <mark className="plugin">Cineware</mark> в{" "}
                            <mark className="version">16.X (CC 2019)</mark> и{" "}
                            <mark className="version">15.X (CC 2018)</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([16, 1], [16, 0]) && (
                  <>
                    <Divider>16.X (CC 2019)</Divider>
                    <ul>
                      {isFeatureAffected(16, 1) && (
                        <li>
                          Инструмент <mark className="select">«Content-Aware Fill»</mark>{" "}
                          <a href="https://helpx.adobe.com/after-effects/desktop/remove-objects-from-your-videos/content-aware-fill.html#TheContentAwareFillpanel">
                            появился
                          </a>{" "}
                          в <mark className="version">16.1 (CC 2019)</mark>. В{" "}
                          <mark className="version">15.X (CC 2018)</mark> панель заливки
                          отсутствует: уже сгенерированные секвенции останутся обычным
                          футажем, но пересчитать кадры нельзя.
                        </li>
                      )}
                      {isFeatureAffected(16, 0) && (
                        <>
                          <li>
                            Булавки <mark className="select">«Bend»</mark> и{" "}
                            <mark className="select">«Advanced»</mark> в{" "}
                            <mark className="select">«Puppet Tool»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/animate-in-after-effects/animate-with-puppet-tools/animating-puppet-tools.html#Workwithadvancedpinsandbendpins">
                              добавлены
                            </a>{" "}
                            в <mark className="version">16.0 (CC 2019)</mark>. В{" "}
                            <mark className="version">15.X (CC 2018)</mark> эти булавки не
                            поддерживаются и сетка марионетки сбросится или исказится; при
                            экспорте из первой сборки{" "}
                            <mark className="version">16.0.0 (2019)</mark> также
                            встречался баг с вылетом при открытии, исправленный в{" "}
                            <mark className="version">16.0.1 (2019)</mark>.
                          </li>
                          <li>
                            Функция <mark className="code">hexToRgb()</mark> и свойство{" "}
                            <mark className="code">marker.protectedRegion</mark> в
                            выражениях появились в{" "}
                            <mark className="version">16.0 (CC 2019)</mark> и в{" "}
                            <mark className="version">15.X (CC 2018)</mark> вызовут
                            ошибку.
                          </li>
                          <li>
                            Адаптивный тайминг{" "}
                            <mark className="select">«Responsive Design — Time»</mark> с
                            защищёнными областями{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/motion-graphics/add-responsive-design/responsive-design.html">
                              появился
                            </a>{" "}
                            в <mark className="version">16.0 (CC 2019)</mark>. В{" "}
                            <mark className="version">15.X (CC 2018)</mark> маркеры
                            пропадут, а длительность прекомпозиций перестанет
                            подстраиваться при растяжении слоя.
                          </li>
                          <li>
                            Группы контролов и выбор шрифта в{" "}
                            <mark className="select">«Essential Graphics»</mark> появились
                            в <mark className="version">16.0 (CC 2019)</mark> и в{" "}
                            <mark className="version">15.X (CC 2018)</mark> сбросятся.
                          </li>
                          <li>
                            Проходы глубины{" "}
                            <mark className="select">«Depth Passes for 3D»</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/apply-effects-and-animation-presets/list-of-effects/3d-channel-effects.html#Depthpassesfor3Dcompositions">
                              появились
                            </a>{" "}
                            в <mark className="version">16.0 (CC 2019)</mark> и в{" "}
                            <mark className="version">15.X (CC 2018)</mark> не
                            формируются.
                          </li>
                          <li>
                            Селективные кривые в{" "}
                            <mark className="plugin">Lumetri Color</mark> добавлены в{" "}
                            <mark className="version">16.0 (CC 2019)</mark> и в{" "}
                            <mark className="version">15.X (CC 2018)</mark> сбросятся.
                          </li>
                          <li>
                            Импорт проектов <mark className="file">FLA</mark> из{" "}
                            <mark className="app">Adobe Animate</mark>{" "}
                            <a href="https://helpx.adobe.com/after-effects/desktop/work-with-other-applications/work-with-other-adobe-applications/effects-applications.html#animate">
                              появился
                            </a>{" "}
                            в <mark className="version">16.0 (CC 2019)</mark> и в{" "}
                            <mark className="version">15.X (CC 2018)</mark> не работает.
                          </li>
                          <li>
                            Данные трекинга из встроенного плагина{" "}
                            <mark className="plugin">Mocha AE CC</mark> версии{" "}
                            <mark className="version">16.0 (CC 2019)</mark> не откроются в
                            старом внешнем <mark className="plugin">Mocha AE</mark> из{" "}
                            <mark className="version">15.X (CC 2018)</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
                {hasVisibleItem([16, 0], [15, 1]) && (
                  <>
                    <Divider>15.X (CC 2018)</Divider>
                    <ul>
                      {isFeatureAffected(16, 0) && (
                        <li>
                          В релизе <mark className="version">15.X (CC 2018)</mark>{" "}
                          <a href="https://helpx.adobe.com/after-effects/desktop/work-with-expressions/expression-basics/legacy-and-extend-script-engine.html#incompatible-legacy-syntax">
                            отсутствует
                          </a>{" "}
                          движок <mark className="file-code">JavaScript</mark> — там
                          работает только{" "}
                          <mark className="file-code">Legacy ExtendScript</mark> на базе{" "}
                          <mark className="file-code">ES3</mark>. Стрелочные функции,{" "}
                          <mark className="code">let</mark>,{" "}
                          <mark className="code">const</mark>, шаблонные строки,{" "}
                          <mark className="code">.includes()</mark>, оператор{" "}
                          <mark className="code">**</mark>,{" "}
                          <mark className="code">JSON</mark>,{" "}
                          <mark className="code">posterizeTime(0)</mark> и{" "}
                          <mark className="code">$.engineName</mark> сломают выражения, а
                          ссылки на свойства в{" "}
                          <mark className="select">«Source Text»</mark> без{" "}
                          <mark className="code">.value</mark> выведут{" "}
                          <mark className="code">[object Property]</mark>.{" "}
                          <em className="article-note-muted">
                            Конвертер автоматически адаптирует синтаксис, но нетипичные
                            конструкции стоит проверить вручную.
                          </em>
                        </li>
                      )}
                      {isFeatureAffected(15, 1) && (
                        <>
                          <li>
                            В первой сборке{" "}
                            <mark className="version">15.0 (CC 2018)</mark> отсутствуют{" "}
                            <mark className="select">«Master Properties»</mark> из{" "}
                            <mark className="version">15.1 (CC 2018)</mark>, а в версиях
                            ниже <mark className="version">CC 2018</mark> вложенные
                            композиции полностью сбросятся к исходному состоянию.
                          </li>
                          <li>
                            Импорт таблиц <mark className="file">CSV</mark> и{" "}
                            <mark className="file">TSV</mark> для data-driven анимации
                            появился в <mark className="version">15.1 (CC 2018)</mark>. В{" "}
                            <mark className="version">15.0 (CC 2018)</mark> работал только{" "}
                            <mark className="file">JSON</mark>.
                          </li>
                          <li>
                            Объект <mark className="code">thisProject</mark> со свойствами{" "}
                            <mark className="code">fullPath</mark>,{" "}
                            <mark className="code">bitsPerChannel</mark>,{" "}
                            <mark className="code">linearBlending</mark> и импорт
                            библиотек выражений <mark className="file">JSX</mark>{" "}
                            появились в <mark className="version">15.1 (CC 2018)</mark> и
                            в <mark className="version">15.0 (CC 2018)</mark> не работают.
                          </li>
                          <li>
                            Ранний <mark className="plugin">Advanced Puppet Engine</mark>{" "}
                            появился в <mark className="version">15.1 (CC 2018)</mark> и в{" "}
                            <mark className="version">15.0 (CC 2018)</mark> отсутствует.
                          </li>
                          <li>
                            Эффект <mark className="plugin">Video Limiter</mark> добавлен
                            в <mark className="version">15.1 (CC 2018)</mark> и в{" "}
                            <mark className="version">15.0 (CC 2018)</mark> выдаст{" "}
                            <mark className="warning">«Missing Effect»</mark>.
                          </li>
                        </>
                      )}
                    </ul>
                  </>
                )}
              </div>
            </div>
          </RemoveScroll>
        </Modal>
      </div>
      {targetVersion && (
        <Addition type="warning">
          <ul>
            <li>
              Ознакомьтесь со{" "}
              <button
                type="button"
                onClick={openIssuesModal}
              >
                списком нюансов
              </button>{" "}
              при открытии проекта в более старой версии{" "}
              <mark className="app">Adobe After Effects</mark>.
            </li>
            {targetVersion <= 22 && (
              <li>
                Для открытия конвертированного файла используйте{" "}
                <mark className="select">«File» → «Import» → «File»</mark> или комбинацию
                клавиш <mark className="key">Ctrl + I</mark> в пустом или уже открытом
                проекте.
              </li>
            )}
          </ul>
        </Addition>
      )}
    </>
  );
};

export default AepDowngradeConverter;
